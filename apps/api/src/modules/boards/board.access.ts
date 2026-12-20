import { and, eq } from "drizzle-orm";
import type { Role } from "@flowboard/shared";
import { assertCan } from "../../authz/policy";
import { db, type DbTransaction } from "../../db/client";
import {
    boards,
    cards,
    labels,
    lists,
    memberships,
    comments,
    type Board,
    type CardRow,
    type LabelRow,
    type ListRow,
    type CommentRow,
} from "../../db/schema";
import { conflict, notFound } from "../../lib/errors";

// What every loader returns: the board it belongs to + MY role in that board's workspace.
export interface BoardContext {
    board: Board;
    role: Role;
}
export interface ListContext extends BoardContext {
    list: ListRow;
}
export interface CardContext extends BoardContext {
    card: CardRow;
}
export interface LabelContext extends BoardContext {
    label: LabelRow;
}
export interface CommentContext extends BoardContext {
    comment: CommentRow;
}

// ---------------------------------------------------------------
// The loaders. Each: one query, joined with MY membership.
// If I am not a member of the workspace, the join yields NO ROW => 404.
// ---------------------------------------------------------------

export async function requireBoardAccess(userId: string, boardId: string): Promise<BoardContext> {
    const [row] = await db
        .select({ board: boards, role: memberships.role })
        .from(boards)
        .innerJoin(
            memberships,
            // "my membership in the workspace that owns this board"
            and(eq(memberships.workspaceId, boards.workspaceId), eq(memberships.userId, userId)),
        )
        .where(eq(boards.id, boardId))
        .limit(1);

    if (!row) throw notFound("Board not found");
    return row;
}

export async function requireListAccess(userId: string, listId: string): Promise<ListContext> {
    const [row] = await db
        .select({ list: lists, board: boards, role: memberships.role })
        .from(lists)
        .innerJoin(boards, eq(lists.boardId, boards.id))
        .innerJoin(
            memberships,
            and(eq(memberships.workspaceId, boards.workspaceId), eq(memberships.userId, userId)),
        )
        .where(eq(lists.id, listId))
        .limit(1);

    if (!row) throw notFound("List not found");
    return row;
}

export async function requireCardAccess(userId: string, cardId: string): Promise<CardContext> {
    const [row] = await db
        .select({ card: cards, board: boards, role: memberships.role })
        .from(cards)
        .innerJoin(boards, eq(cards.boardId, boards.id)) // the denormalised board_id pays off here
        .innerJoin(
            memberships,
            and(eq(memberships.workspaceId, boards.workspaceId), eq(memberships.userId, userId)),
        )
        .where(eq(cards.id, cardId))
        .limit(1);

    if (!row) throw notFound("Card not found");
    return row;
}

export async function requireLabelAccess(userId: string, labelId: string): Promise<LabelContext> {
    const [row] = await db
        .select({ label: labels, board: boards, role: memberships.role })
        .from(labels)
        .innerJoin(boards, eq(labels.boardId, boards.id))
        .innerJoin(
            memberships,
            and(eq(memberships.workspaceId, boards.workspaceId), eq(memberships.userId, userId)),
        )
        .where(eq(labels.id, labelId))
        .limit(1);

    if (!row) throw notFound("Label not found");
    return row;
}

// ---------------------------------------------------------------
// Write gate: my role must allow writing AND the board must not be archived.
// ---------------------------------------------------------------
export function assertBoardWritable(ctx: BoardContext): void {
    assertCan(ctx.role, "board:write"); // 403 first (viewers)
    if (ctx.board.archivedAt) {
        throw conflict("This board is archived and read-only", "BOARD_ARCHIVED"); // 409 second
    }
}

// ---------------------------------------------------------------
// Row locks. Call these INSIDE a transaction, BEFORE reading siblings.
// "SELECT ... FOR UPDATE" locks the row until the transaction ends.
// Anyone else who tries to lock the same row WAITS. That serialises writers,
// so two simultaneous "add a card" requests cannot invent the same position.
// ---------------------------------------------------------------
export async function lockBoardRow(tx: DbTransaction, boardId: string): Promise<void> {
    const rows = await tx
        .select({ id: boards.id })
        .from(boards)
        .where(eq(boards.id, boardId))
        .for("update");
    if (rows.length === 0) throw notFound("Board not found"); // deleted while we were working
}

export async function lockListRow(tx: DbTransaction, listId: string): Promise<void> {
    const rows = await tx
        .select({ id: lists.id })
        .from(lists)
        .where(eq(lists.id, listId))
        .for("update");
    if (rows.length === 0) throw notFound("List not found");
}

export async function requireCommentAccess(
    userId: string,
    commentId: string,
): Promise<CommentContext> {
    const [row] = await db
        .select({ comment: comments, board: boards, role: memberships.role })
        .from(comments)
        .innerJoin(boards, eq(comments.boardId, boards.id))
        .innerJoin(
            memberships,
            and(eq(memberships.workspaceId, boards.workspaceId), eq(memberships.userId, userId)),
        )
        .where(eq(comments.id, commentId))
        .limit(1);

    if (!row) throw notFound("Comment not found");
    return row;
}
