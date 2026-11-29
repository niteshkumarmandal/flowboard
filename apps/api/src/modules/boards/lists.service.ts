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

  return db.transaction(async (tx) => {
    await lockBoardRow(tx, boardId); // serialise list writers on this board

    const siblings = await tx
      .select({ id: lists.id, position: lists.position })
      .from(lists)
      .where(eq(lists.boardId, boardId));

    // Quota check (inside the lock, so two requests cannot both squeeze past the limit).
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

    return toListSummary(row);
  });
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

  return toListSummary(row);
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

  return db.transaction(async (tx) => {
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

    const [row] = await tx.update(lists).set({ position }).where(eq(lists.id, listId)).returning();
    if (!row) throw new AppError(404, "NOT_FOUND", "List not found");

    return toListSummary(row);
  });
}

// ---------------------------------------------------------------
// DELETE (its cards go with it, via ON DELETE CASCADE)
// ---------------------------------------------------------------
export async function deleteList(userId: string, listId: string): Promise<void> {
  const ctx = await requireListAccess(userId, listId);
  assertBoardWritable(ctx);

  await db.delete(lists).where(eq(lists.id, listId));
}
