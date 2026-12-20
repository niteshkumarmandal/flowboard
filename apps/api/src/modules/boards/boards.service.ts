import { and, desc, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import type {
    BoardDetail,
    BoardSummary,
    CreateBoardInput,
    ListBoardsQuery,
    Paginated,
    UpdateBoardInput,
} from "@flowboard/shared";
import { assertCan } from "../../authz/policy";
import { db } from "../../db/client";
import { boards, cardAssignees, cardLabels, cards, labels, lists } from "../../db/schema";
import { conflict, notFound } from "../../lib/errors";
import { byPosition } from "../../lib/ordering";
import { decodeCursor, encodeCursor } from "../../lib/pagination";
import { requireMembership } from "../workspaces/workspaces.service";
import { requireBoardAccess } from "./board.access";
import { toBoardSummary, toCardSummary, toLabelSummary, toListSummary } from "./board.mappers";
import { publishBoardEvent } from "../../realtime/events";
import { recordEvent, scopeOf } from "../../jobs/outbox";

// ---------------------------------------------------------------
// LIST (paginated, newest first)
// ---------------------------------------------------------------
export async function listBoards(
    userId: string,
    workspaceId: string,
    query: ListBoardsQuery,
): Promise<Paginated<BoardSummary>> {
    const role = await requireMembership(userId, workspaceId);
    assertCan(role, "board:read");

    // Build the WHERE conditions step by step.
    const conditions = [
        eq(boards.workspaceId, workspaceId), // ALWAYS scoped to this workspace
        query.archived ? isNotNull(boards.archivedAt) : isNull(boards.archivedAt),
    ];

    // Keyset condition: "rows that come AFTER the cursor in (createdAt DESC, id DESC) order".
    //   created_at < c.createdAt
    //   OR (created_at = c.createdAt AND id < c.id)      <- tie-break for equal timestamps
    if (query.cursor) {
        const cursor = decodeCursor(query.cursor);
        const afterCursor = or(
            lt(boards.createdAt, cursor.createdAt),
            and(eq(boards.createdAt, cursor.createdAt), lt(boards.id, cursor.id)),
        );
        if (afterCursor) conditions.push(afterCursor);
    }

    // Ask for ONE MORE than the page size. If we get it, there is a next page.
    const rows = await db
        .select()
        .from(boards)
        .where(and(...conditions))
        .orderBy(desc(boards.createdAt), desc(boards.id))
        .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const pageRows = hasMore ? rows.slice(0, query.limit) : rows; // drop the extra row

    const lastRow = pageRows.at(-1);
    const nextCursor =
        hasMore && lastRow ? encodeCursor({ createdAt: lastRow.createdAt, id: lastRow.id }) : null;

    return { items: pageRows.map(toBoardSummary), nextCursor };
}

// ---------------------------------------------------------------
// CREATE
// ---------------------------------------------------------------
export async function createBoard(
    userId: string,
    workspaceId: string,
    input: CreateBoardInput,
): Promise<BoardSummary> {
    const role = await requireMembership(userId, workspaceId);
    assertCan(role, "board:write");

    const [board] = await db
        .insert(boards)
        .values({
            workspaceId,
            title: input.title,
            description: input.description ?? null,
            createdBy: userId,
        })
        .returning();
    if (!board) throw new Error("Insert returned no row");

    return toBoardSummary(board);
}

// ---------------------------------------------------------------
// GET THE WHOLE BOARD (lists + cards + labels) in a constant number of queries
// ---------------------------------------------------------------

// Tiny helper: [{key, value}, ...] -> Map<key, value[]>
function groupValues<T>(
    rows: T[],
    keyOf: (row: T) => string,
    valueOf: (row: T) => string,
): Map<string, string[]> {
    const map = new Map<string, string[]>();
    for (const row of rows) {
        const key = keyOf(row);
        const existing = map.get(key);
        if (existing) existing.push(valueOf(row));
        else map.set(key, [valueOf(row)]);
    }
    return map;
}

export async function getBoardDetail(userId: string, boardId: string): Promise<BoardDetail> {
    const ctx = await requireBoardAccess(userId, boardId);
    assertCan(ctx.role, "board:read");

    // FIVE queries, all independent, so run them at the same time.
    // The two junction queries join to cards ONLY to filter by board.
    const [listRows, cardRows, labelRows, cardLabelRows, assigneeRows] = await Promise.all([
        db.select().from(lists).where(eq(lists.boardId, boardId)),
        db.select().from(cards).where(eq(cards.boardId, boardId)),
        db.select().from(labels).where(eq(labels.boardId, boardId)),
        db
            .select({ cardId: cardLabels.cardId, labelId: cardLabels.labelId })
            .from(cardLabels)
            .innerJoin(cards, eq(cardLabels.cardId, cards.id))
            .where(eq(cards.boardId, boardId)),
        db
            .select({ cardId: cardAssignees.cardId, userId: cardAssignees.userId })
            .from(cardAssignees)
            .innerJoin(cards, eq(cardAssignees.cardId, cards.id))
            .where(eq(cards.boardId, boardId)),
    ]);

    // Build lookup tables so assembling is O(number of rows), not O(rows x rows).
    const labelIdsByCard = groupValues(
        cardLabelRows,
        (r) => r.cardId,
        (r) => r.labelId,
    );
    const assigneeIdsByCard = groupValues(
        assigneeRows,
        (r) => r.cardId,
        (r) => r.userId,
    );

    return {
        board: toBoardSummary(ctx.board),
        // Sorted in JS with byPosition
        lists: [...listRows].sort(byPosition).map(toListSummary),
        cards: [...cardRows]
            .sort(byPosition)
            .map((c) =>
                toCardSummary(c, labelIdsByCard.get(c.id) ?? [], assigneeIdsByCard.get(c.id) ?? []),
            ),
        labels: labelRows.map(toLabelSummary),
        role: ctx.role,
    };
}

// ---------------------------------------------------------------
// UPDATE (rename, describe, archive, unarchive)
// ---------------------------------------------------------------
export async function updateBoard(
    userId: string,
    boardId: string,
    input: UpdateBoardInput,
): Promise<BoardSummary> {
    const ctx = await requireBoardAccess(userId, boardId);
    assertCan(ctx.role, "board:write");

    // An archived board is read-only. The ONLY allowed change is un-archiving it.
    if (ctx.board.archivedAt && input.archived !== false) {
        throw conflict("This board is archived and read-only", "BOARD_ARCHIVED");
    }

    // Copy ONLY the fields the client sent. (No "...input" spread: that is how
    // mass-assignment bugs happen when someone later adds a sensitive column.)
    const changes: Partial<typeof boards.$inferInsert> = {};
    if (input.title !== undefined) changes.title = input.title;
    if (input.description !== undefined) changes.description = input.description;
    if (input.archived !== undefined) changes.archivedAt = input.archived ? new Date() : null;

    const rows = await db.transaction(async (tx) => {
        const updated = await tx
            .update(boards)
            .set(changes)
            .where(eq(boards.id, boardId))
            .returning();

        // Archiving or un-archiving is worth a line in the feed (and only if it really changed).
        const wasArchived = ctx.board.archivedAt !== null;
        if (updated[0] && input.archived !== undefined && wasArchived !== input.archived) {
            await recordEvent(tx, scopeOf(ctx), {
                type: input.archived ? "board.archived" : "board.unarchived",
                data: {},
            });
        }
        return updated;
    });

    const row = rows[0];
    if (!row) throw notFound("Board not found");

    const summary = toBoardSummary(row);
    publishBoardEvent(boardId, { type: "board.updated", board: summary });
    return summary;
}

// ---------------------------------------------------------------
// DELETE (owners only: destructive)
// ---------------------------------------------------------------
export async function deleteBoard(userId: string, boardId: string): Promise<void> {
    const ctx = await requireBoardAccess(userId, boardId);
    assertCan(ctx.role, "board:delete");

    // ON DELETE CASCADE removes its lists, cards, labels and links automatically.
    await db.delete(boards).where(eq(boards.id, boardId));
    publishBoardEvent(boardId, { type: "board.deleted" });
}
