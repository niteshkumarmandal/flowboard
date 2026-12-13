import { count, eq } from "drizzle-orm";
import type { CreateLabelInput, LabelSummary, UpdateLabelInput } from "@flowboard/shared";
import { MAX_LABELS_PER_BOARD } from "../../config/constants";
import { db } from "../../db/client";
import { isUniqueViolation } from "../../db/errors";
import { labels } from "../../db/schema";
import { AppError, conflict, notFound } from "../../lib/errors";
import { assertBoardWritable, requireBoardAccess, requireLabelAccess } from "./board.access";
import { toLabelSummary } from "./board.mappers";
import { publishBoardEvent } from "../../realtime/events";

export async function createLabel(
    userId: string,
    boardId: string,
    input: CreateLabelInput,
): Promise<LabelSummary> {
    const ctx = await requireBoardAccess(userId, boardId);
    assertBoardWritable(ctx);

    // Quota. (Approximate under heavy concurrency, which is fine for a soft cap like this.)
    const [total] = await db
        .select({ value: count() })
        .from(labels)
        .where(eq(labels.boardId, boardId));
    if ((total?.value ?? 0) >= MAX_LABELS_PER_BOARD) {
        throw new AppError(
            409,
            "LIMIT_REACHED",
            `A board can have at most ${MAX_LABELS_PER_BOARD} labels`,
        );
    }

    try {
        const [row] = await db
            .insert(labels)
            .values({ boardId, name: input.name, color: input.color })
            .returning();
        if (!row) throw new Error("Insert returned no row");
        const label = toLabelSummary(row);
        publishBoardEvent(boardId, { type: "label.created", label });
        return label;
    } catch (err) {
        // The unique index (board_id, name) fired: that name is taken on this board.
        if (isUniqueViolation(err))
            throw conflict("A label with this name already exists", "LABEL_EXISTS");
        throw err;
    }
}

export async function updateLabel(
    userId: string,
    labelId: string,
    input: UpdateLabelInput,
): Promise<LabelSummary> {
    const ctx = await requireLabelAccess(userId, labelId);
    assertBoardWritable(ctx);

    const changes: Partial<typeof labels.$inferInsert> = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.color !== undefined) changes.color = input.color;

    try {
        const [row] = await db
            .update(labels)
            .set(changes)
            .where(eq(labels.id, labelId))
            .returning();
        if (!row) throw notFound("Label not found");
        const label = toLabelSummary(row);
        publishBoardEvent(ctx.board.id, { type: "label.updated", label });
        return label;
    } catch (err) {
        if (isUniqueViolation(err))
            throw conflict("A label with this name already exists", "LABEL_EXISTS");
        throw err;
    }
}

export async function deleteLabel(userId: string, labelId: string): Promise<void> {
    const ctx = await requireLabelAccess(userId, labelId);
    assertBoardWritable(ctx);

    // card_labels rows referencing it vanish via ON DELETE CASCADE.
    await db.delete(labels).where(eq(labels.id, labelId));
    publishBoardEvent(ctx.board.id, { type: "label.deleted", labelId });
}
