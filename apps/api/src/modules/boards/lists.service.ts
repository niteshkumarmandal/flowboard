import { and, eq, ne } from "drizzle-orm";
import type { BoardListSummary, CreateListInput, MoveListInput } from "@flowboard/shared";
import { MAX_LISTS_PER_BOARD } from "../../config/constants";
import { db, type DbTransaction } from "../../db/client";
import { lists } from "../../db/schema";
import { AppError } from "../../lib/errors";
import { appendPlacement, computePlacement } from "../../lib/ordering";
import {
    assertBoardWritable,
    lockBoardRow,
    requireBoardAccess,
    requireListAccess,
} from "./board.access";
import { toListSummary } from "./board.mappers";
import { publishBoardEvent } from "../../realtime/events";
import { recordEvent, scopeOf } from "../../jobs/outbox";

// Save renumbered siblings (only happens in the rare tie-repair case).
async function applyResets(tx: DbTransaction, resets: Map<string, string> | null) {
    if (!resets) return;
    for (const [id, position] of resets) {
        await tx.update(lists).set({ position }).where(eq(lists.id, id));
    }
}

// ---------------------------------------------------------------
// CREATE (appended at the end)
// ---------------------------------------------------------------
export async function createList(
    userId: string,
    boardId: string,
    input: CreateListInput,
): Promise<BoardListSummary> {
    const ctx = await requireBoardAccess(userId, boardId);
    assertBoardWritable(ctx);

    const { list, renumbered } = await db.transaction(async (tx) => {
        await lockBoardRow(tx, boardId);

        const siblings = await tx
            .select({ id: lists.id, position: lists.position })
            .from(lists)
            .where(eq(lists.boardId, boardId));

        if (siblings.length >= MAX_LISTS_PER_BOARD) {
            throw new AppError(
                409,
                "LIMIT_REACHED",
                `A board can have at most ${MAX_LISTS_PER_BOARD} lists`,
            );
        }

        const { position, resets } = appendPlacement(siblings);
        await applyResets(tx, resets);

        const [row] = await tx
            .insert(lists)
            .values({ boardId, title: input.title, position })
            .returning();
        if (!row) throw new Error("Insert returned no row");
        await recordEvent(tx, scopeOf(ctx), {
            type: "list.created",
            data: { listTitle: row.title },
        });

        return { list: toListSummary(row), renumbered: resets !== null };
    });

    // The transaction is committed: now tell everyone watching this board.
    publishBoardEvent(boardId, { type: "list.created", list });
    if (renumbered) publishBoardEvent(boardId, { type: "board.resync" }); // sibling positions changed too
    return list;
}

// ---------------------------------------------------------------
// RENAME
// ---------------------------------------------------------------
export async function renameList(
    userId: string,
    listId: string,
    input: CreateListInput,
): Promise<BoardListSummary> {
    const ctx = await requireListAccess(userId, listId);
    assertBoardWritable(ctx);

    const [row] = await db
        .update(lists)
        .set({ title: input.title })
        .where(eq(lists.id, listId))
        .returning();
    if (!row) throw new AppError(404, "NOT_FOUND", "List not found");

    const list = toListSummary(row);
    publishBoardEvent(ctx.board.id, { type: "list.updated", list });
    return list;
}

// ---------------------------------------------------------------
// MOVE (reorder inside the board)
// ---------------------------------------------------------------
export async function moveList(
    userId: string,
    listId: string,
    input: MoveListInput,
): Promise<BoardListSummary> {
    const ctx = await requireListAccess(userId, listId);
    assertBoardWritable(ctx);

    const { list, renumbered } = await db.transaction(async (tx) => {
        await lockBoardRow(tx, ctx.board.id);

        // The siblings are the OTHER lists of the board. We must exclude the list we are
        // moving, otherwise it could end up "placed after itself".
        const siblings = await tx
            .select({ id: lists.id, position: lists.position })
            .from(lists)
            .where(and(eq(lists.boardId, ctx.board.id), ne(lists.id, listId)));

        // Throws 400 INVALID_PLACEMENT if prevListId is not one of the siblings.
        const { position, resets } = computePlacement(siblings, input.prevListId);
        await applyResets(tx, resets);

        const [row] = await tx
            .update(lists)
            .set({ position })
            .where(eq(lists.id, listId))
            .returning();
        if (!row) throw new AppError(404, "NOT_FOUND", "List not found");

        return { list: toListSummary(row), renumbered: resets !== null };
    });

    publishBoardEvent(ctx.board.id, { type: "list.moved", list });
    if (renumbered) publishBoardEvent(ctx.board.id, { type: "board.resync" });
    return list;
}

// ---------------------------------------------------------------
// DELETE (its cards go with it, via ON DELETE CASCADE)
// ---------------------------------------------------------------
export async function deleteList(userId: string, listId: string): Promise<void> {
    const ctx = await requireListAccess(userId, listId);
    assertBoardWritable(ctx);

    await db.transaction(async (tx) => {
        await tx.delete(lists).where(eq(lists.id, listId));
        await recordEvent(tx, scopeOf(ctx), {
            type: "list.deleted",
            data: { listTitle: ctx.list.title },
        });
    });

    publishBoardEvent(ctx.board.id, { type: "list.deleted", listId });
}
