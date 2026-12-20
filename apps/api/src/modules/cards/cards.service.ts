import { and, count, eq, inArray, ne, sql } from "drizzle-orm";
import type {
    CardSummary,
    CreateCardInput,
    MoveCardInput,
    UpdateCardInput,
} from "@flowboard/shared";
import { assertCan } from "../../authz/policy";
import { MAX_CARDS_PER_BOARD } from "../../config/constants";
import { db, type DbExecutor, type DbTransaction } from "../../db/client";
import {
    cardAssignees,
    cardLabels,
    cards,
    labels,
    lists,
    memberships,
    type CardRow,
} from "../../db/schema";
import { AppError, badRequest, notFound } from "../../lib/errors";
import { appendPlacement, computePlacement } from "../../lib/ordering";
import {
    assertBoardWritable,
    lockListRow,
    requireCardAccess,
    requireListAccess,
} from "../boards/board.access";
import { toCardSummary } from "../boards/board.mappers";
import { publishBoardEvent } from "../../realtime/events";
import { recordEvent, scopeOf } from "../../jobs/outbox";

// Save renumbered siblings (rare tie-repair case).
async function applyResets(tx: DbTransaction, resets: Map<string, string> | null) {
    if (!resets) return;
    for (const [id, position] of resets) {
        await tx.update(cards).set({ position }).where(eq(cards.id, id));
    }
}

// Build the full API shape for ONE card: the row + its label ids + its assignee ids.
async function loadCardSummary(executor: DbExecutor, card: CardRow): Promise<CardSummary> {
    const labelRows = await executor
        .select({ labelId: cardLabels.labelId })
        .from(cardLabels)
        .where(eq(cardLabels.cardId, card.id));
    const assigneeRows = await executor
        .select({ userId: cardAssignees.userId })
        .from(cardAssignees)
        .where(eq(cardAssignees.cardId, card.id));

    return toCardSummary(
        card,
        labelRows.map((r) => r.labelId),
        assigneeRows.map((r) => r.userId),
    );
}

// ---------------------------------------------------------------
// CREATE (appended at the bottom of a list)
// ---------------------------------------------------------------
export async function createCard(
    userId: string,
    listId: string,
    input: CreateCardInput,
): Promise<CardSummary> {
    const ctx = await requireListAccess(userId, listId);
    assertBoardWritable(ctx);

    const { card, renumbered } = await db.transaction(async (tx) => {
        // Cards of one list are ordered together, so lock THIS list's row.
        await lockListRow(tx, listId);

        // Quota: cards per BOARD (not per list).
        const [total] = await tx
            .select({ value: count() })
            .from(cards)
            .where(eq(cards.boardId, ctx.board.id));
        if ((total?.value ?? 0) >= MAX_CARDS_PER_BOARD) {
            throw new AppError(
                409,
                "LIMIT_REACHED",
                `A board can have at most ${MAX_CARDS_PER_BOARD} cards`,
            );
        }

        const siblings = await tx
            .select({ id: cards.id, position: cards.position })
            .from(cards)
            .where(eq(cards.listId, listId));

        const { position, resets } = appendPlacement(siblings);
        await applyResets(tx, resets);

        const [row] = await tx
            .insert(cards)
            .values({
                boardId: ctx.board.id, // keep the denormalised column right
                listId,
                title: input.title,
                description: input.description ?? null,
                dueAt: input.dueAt ? new Date(input.dueAt) : null,
                position,
                createdBy: userId,
            })
            .returning();
        if (!row) throw new Error("Insert returned no row");

        await recordEvent(tx, scopeOf(ctx), {
            type: "card.created",
            data: { cardId: row.id, cardTitle: row.title, listTitle: ctx.list.title },
        });

        return { card: toCardSummary(row, [], []), renumbered: resets !== null }; // a brand-new card has no labels or assignees
    });

    publishBoardEvent(ctx.board.id, { type: "card.created", card });
    if (renumbered) publishBoardEvent(ctx.board.id, { type: "board.resync" });
    return card;
}

// ---------------------------------------------------------------
// READ ONE
// ---------------------------------------------------------------
export async function getCard(userId: string, cardId: string): Promise<CardSummary> {
    const ctx = await requireCardAccess(userId, cardId);
    assertCan(ctx.role, "board:read");
    return loadCardSummary(db, ctx.card);
}

// ---------------------------------------------------------------
// UPDATE CONTENT (optimistic concurrency)
// ---------------------------------------------------------------
export async function updateCard(
    userId: string,
    cardId: string,
    input: UpdateCardInput,
): Promise<CardSummary> {
    const ctx = await requireCardAccess(userId, cardId);
    assertBoardWritable(ctx);

    const changes: Partial<typeof cards.$inferInsert> = {};
    if (input.title !== undefined) changes.title = input.title;
    if (input.description !== undefined) changes.description = input.description;
    if (input.dueAt !== undefined)
        changes.dueAt = input.dueAt === null ? null : new Date(input.dueAt);

    // Which fields did the person actually change? (for the activity sentence)
    const fields = (["title", "description", "dueAt"] as const).filter(
        (field) => input[field] !== undefined,
    );

    const row = await db.transaction(async (tx) => {
        const updated = await tx
            .update(cards)
            .set({ ...changes, version: sql`${cards.version} + 1` })
            .where(and(eq(cards.id, cardId), eq(cards.version, input.version)))
            .returning();

        const updatedRow = updated[0];
        if (!updatedRow) return null; // stale version: nothing was changed, nothing is recorded

        await recordEvent(tx, scopeOf(ctx), {
            type: "card.updated",
            data: { cardId, cardTitle: updatedRow.title, fields },
        });
        return updatedRow;
    });

    if (!row) {
        const [current] = await db
            .select({ version: cards.version })
            .from(cards)
            .where(eq(cards.id, cardId))
            .limit(1);
        if (!current) throw notFound("Card not found");
        throw new AppError(
            409,
            "VERSION_CONFLICT",
            "This card was changed by someone else. Reload it and try again.",
            { currentVersion: current.version },
        );
    }

    const card = await loadCardSummary(db, row);
    publishBoardEvent(ctx.board.id, { type: "card.updated", card });
    return card;
}
// ---------------------------------------------------------------
// MOVE (reorder in a list, or move to another list of the same board)
// ---------------------------------------------------------------
export async function moveCard(
    userId: string,
    cardId: string,
    input: MoveCardInput,
): Promise<CardSummary> {
    const ctx = await requireCardAccess(userId, cardId);
    assertBoardWritable(ctx);

    if (input.prevCardId === cardId) {
        throw badRequest("A card cannot be placed after itself", "INVALID_PLACEMENT");
    }

    const [targetList] = await db
        .select({ id: lists.id, title: lists.title })
        .from(lists)
        .where(and(eq(lists.id, input.listId), eq(lists.boardId, ctx.board.id)))
        .limit(1);
    if (!targetList) throw notFound("List not found");

    // Only a move to ANOTHER list is worth recording. We need the old list's title for the sentence.
    const changedList = ctx.card.listId !== input.listId;
    let fromListTitle = "";
    if (changedList) {
        const [from] = await db
            .select({ title: lists.title })
            .from(lists)
            .where(eq(lists.id, ctx.card.listId))
            .limit(1);
        fromListTitle = from?.title ?? "";
    }

    let renumbered = false;

    await db.transaction(async (tx) => {
        await lockListRow(tx, input.listId);

        const siblings = await tx
            .select({ id: cards.id, position: cards.position })
            .from(cards)
            .where(and(eq(cards.listId, input.listId), ne(cards.id, cardId)));

        const { position, resets } = computePlacement(siblings, input.prevCardId);
        renumbered = resets !== null;
        await applyResets(tx, resets);

        await tx.update(cards).set({ listId: input.listId, position }).where(eq(cards.id, cardId));

        if (changedList) {
            await recordEvent(tx, scopeOf(ctx), {
                type: "card.moved",
                data: {
                    cardId,
                    cardTitle: ctx.card.title,
                    fromListTitle,
                    toListTitle: targetList.title,
                },
            });
        }
    });

    const [fresh] = await db.select().from(cards).where(eq(cards.id, cardId)).limit(1);
    if (!fresh) throw notFound("Card not found");

    const card = await loadCardSummary(db, fresh);
    publishBoardEvent(ctx.board.id, { type: "card.moved", card });
    if (renumbered) publishBoardEvent(ctx.board.id, { type: "board.resync" });
    return card;
}
// ---------------------------------------------------------------
// DELETE
// ---------------------------------------------------------------
export async function deleteCard(userId: string, cardId: string): Promise<void> {
    const ctx = await requireCardAccess(userId, cardId);
    assertBoardWritable(ctx);

    await db.transaction(async (tx) => {
        await tx.delete(cards).where(eq(cards.id, cardId));
        // The title is stored IN the event, so history stays readable after the card is gone.
        await recordEvent(tx, scopeOf(ctx), {
            type: "card.deleted",
            data: { cardTitle: ctx.card.title },
        });
    });

    publishBoardEvent(ctx.board.id, { type: "card.deleted", cardId });
}

// ---------------------------------------------------------------
// REPLACE LABELS ("PUT": the list you send becomes the truth)
// ---------------------------------------------------------------
export async function setCardLabels(
    userId: string,
    cardId: string,
    labelIds: string[],
): Promise<CardSummary> {
    const ctx = await requireCardAccess(userId, cardId);
    assertBoardWritable(ctx);

    const unique = [...new Set(labelIds)]; // ignore accidental duplicates

    // AUTHORIZATION check: every label must belong to THIS card's board.
    // (Otherwise someone could attach a label from another workspace.)
    if (unique.length > 0) {
        const found = await db
            .select({ id: labels.id })
            .from(labels)
            .where(and(eq(labels.boardId, ctx.board.id), inArray(labels.id, unique)));
        if (found.length !== unique.length) {
            throw new AppError(
                400,
                "INVALID_LABELS",
                "One or more labels do not belong to this board",
            );
        }
    }

    await db.transaction(async (tx) => {
        await tx.delete(cardLabels).where(eq(cardLabels.cardId, cardId)); // clear the old set
        if (unique.length > 0) {
            await tx.insert(cardLabels).values(unique.map((labelId) => ({ cardId, labelId })));
        }
    });

    const card = await loadCardSummary(db, ctx.card);
    publishBoardEvent(ctx.board.id, { type: "card.updated", card });
    return card;
}

// ---------------------------------------------------------------
// REPLACE ASSIGNEES
// ---------------------------------------------------------------
export async function setCardAssignees(
    userId: string,
    cardId: string,
    userIds: string[],
): Promise<CardSummary> {
    const ctx = await requireCardAccess(userId, cardId);
    assertBoardWritable(ctx);

    const unique = [...new Set(userIds)];

    // AUTHORIZATION check: every assignee must be a member of this board's workspace.
    if (unique.length > 0) {
        const found = await db
            .select({ userId: memberships.userId })
            .from(memberships)
            .where(
                and(
                    eq(memberships.workspaceId, ctx.board.workspaceId),
                    inArray(memberships.userId, unique),
                ),
            );
        if (found.length !== unique.length) {
            throw new AppError(
                400,
                "INVALID_ASSIGNEES",
                "Assignees must be members of this workspace",
            );
        }
    }

    await db.transaction(async (tx) => {
        // Who was assigned BEFORE? We need the difference to know who was added and who was removed.
        const before = (
            await tx
                .select({ userId: cardAssignees.userId })
                .from(cardAssignees)
                .where(eq(cardAssignees.cardId, cardId))
        ).map((row) => row.userId);

        await tx.delete(cardAssignees).where(eq(cardAssignees.cardId, cardId));
        if (unique.length > 0) {
            await tx
                .insert(cardAssignees)
                .values(unique.map((assigneeId) => ({ cardId, userId: assigneeId })));
        }

        for (const assigneeId of unique.filter((id) => !before.includes(id))) {
            await recordEvent(tx, scopeOf(ctx), {
                type: "card.assigned",
                data: { cardId, cardTitle: ctx.card.title, assigneeId },
            });
        }
        for (const assigneeId of before.filter((id) => !unique.includes(id))) {
            await recordEvent(tx, scopeOf(ctx), {
                type: "card.unassigned",
                data: { cardId, cardTitle: ctx.card.title, assigneeId },
            });
        }
    });

    const card = await loadCardSummary(db, ctx.card);
    publishBoardEvent(ctx.board.id, { type: "card.updated", card });
    return card;
}
