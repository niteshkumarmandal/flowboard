import { and, count, desc, eq, inArray } from "drizzle-orm";
import {
    MAX_MENTIONS_PER_COMMENT,
    extractMentionIds,
    toExcerpt,
    type CommentSummary,
    type PageQuerySchema,
} from "@flowboard/shared";
import type { z } from "zod";
import { assertCan, can } from "../../authz/policy";
import { MAX_COMMENTS_PER_CARD } from "../../config/constants";
import { db } from "../../db/client";
import { commentMentions, comments, memberships, type CommentRow } from "../../db/schema";
import { recordEvent, scopeOf } from "../../jobs/outbox";
import { AppError, badRequest, conflict, forbidden } from "../../lib/errors";
import { afterCursor, toPage } from "../../lib/pagination";
import { publishBoardEvent } from "../../realtime/events";
import { requireCardAccess, requireCommentAccess, type BoardContext } from "../boards/board.access";

type PageQuery = z.infer<typeof PageQuerySchema>;

function toCommentSummary(row: CommentRow, mentionIds: string[]): CommentSummary {
    return {
        id: row.id,
        cardId: row.cardId,
        authorId: row.authorId,
        body: row.body,
        mentionIds,
        createdAt: row.createdAt.toISOString(),
        editedAt: row.editedAt ? row.editedAt.toISOString() : null,
    };
}

// Writing comments: the role must allow it AND the board must not be archived.
function assertCanComment(ctx: BoardContext): void {
    assertCan(ctx.role, "comment:write");
    if (ctx.board.archivedAt)
        throw conflict("This board is archived and read-only", "BOARD_ARCHIVED");
}

// Extract mentions from a body, enforce the limit, and keep only members of this workspace.
async function resolveMentions(workspaceId: string, body: string): Promise<string[]> {
    const extracted = extractMentionIds(body);
    if (extracted.length > MAX_MENTIONS_PER_COMMENT) {
        throw badRequest(
            `You can mention at most ${MAX_MENTIONS_PER_COMMENT} people in one comment`,
            "TOO_MANY_MENTIONS",
        );
    }
    if (extracted.length === 0) return [];

    const members = await db
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(
            and(eq(memberships.workspaceId, workspaceId), inArray(memberships.userId, extracted)),
        );
    return members.map((member) => member.userId); // non-members are silently dropped
}

// ---------------------------------------------------------------
// LIST (newest first, paginated)
// ---------------------------------------------------------------
export async function listComments(userId: string, cardId: string, query: PageQuery) {
    const ctx = await requireCardAccess(userId, cardId);
    assertCan(ctx.role, "board:read");

    const rows = await db
        .select()
        .from(comments)
        .where(
            and(
                eq(comments.cardId, cardId),
                afterCursor(comments.createdAt, comments.id, query.cursor),
            ),
        )
        .orderBy(desc(comments.createdAt), desc(comments.id))
        .limit(query.limit + 1);

    const page = toPage(rows, query.limit);

    // Load the mentions of just these comments, then group them by comment.
    const mentionsByComment = new Map<string, string[]>();
    if (page.items.length > 0) {
        const mentionRows = await db
            .select()
            .from(commentMentions)
            .where(
                inArray(
                    commentMentions.commentId,
                    page.items.map((comment) => comment.id),
                ),
            );
        for (const mention of mentionRows) {
            const list = mentionsByComment.get(mention.commentId);
            if (list) list.push(mention.userId);
            else mentionsByComment.set(mention.commentId, [mention.userId]);
        }
    }

    return {
        items: page.items.map((row) => toCommentSummary(row, mentionsByComment.get(row.id) ?? [])),
        nextCursor: page.nextCursor,
    };
}

// ---------------------------------------------------------------
// CREATE
// ---------------------------------------------------------------
export async function createComment(
    userId: string,
    cardId: string,
    body: string,
): Promise<CommentSummary> {
    const ctx = await requireCardAccess(userId, cardId);
    assertCanComment(ctx);

    const mentionIds = await resolveMentions(ctx.board.workspaceId, body);

    const comment = await db.transaction(async (tx) => {
        const [total] = await tx
            .select({ value: count() })
            .from(comments)
            .where(eq(comments.cardId, cardId));
        if ((total?.value ?? 0) >= MAX_COMMENTS_PER_CARD) {
            throw new AppError(
                409,
                "LIMIT_REACHED",
                `A card can have at most ${MAX_COMMENTS_PER_CARD} comments`,
            );
        }

        const [row] = await tx
            .insert(comments)
            .values({ cardId, boardId: ctx.board.id, authorId: userId, body })
            .returning();
        if (!row) throw new Error("Insert returned no row");

        if (mentionIds.length > 0) {
            await tx
                .insert(commentMentions)
                .values(
                    mentionIds.map((mentionedId) => ({ commentId: row.id, userId: mentionedId })),
                );
        }

        // The fact, saved in the SAME transaction as the comment. The worker will do the rest.
        await recordEvent(tx, scopeOf(ctx), {
            type: "comment.created",
            data: {
                cardId,
                cardTitle: ctx.card.title,
                commentId: row.id,
                excerpt: toExcerpt(row.body),
                mentionedUserIds: mentionIds,
            },
        });

        return toCommentSummary(row, mentionIds);
    });

    publishBoardEvent(ctx.board.id, { type: "comment.created", comment }); // live update for open modals
    return comment;
}

// ---------------------------------------------------------------
// EDIT (author only)
// ---------------------------------------------------------------
export async function updateComment(
    userId: string,
    commentId: string,
    body: string,
): Promise<CommentSummary> {
    const ctx = await requireCommentAccess(userId, commentId);
    assertCanComment(ctx);
    if (ctx.comment.authorId !== userId) throw forbidden("You can only edit your own comments");

    const mentionIds = await resolveMentions(ctx.board.workspaceId, body);

    const comment = await db.transaction(async (tx) => {
        const [row] = await tx
            .update(comments)
            .set({ body, editedAt: new Date() })
            .where(eq(comments.id, commentId))
            .returning();
        if (!row) throw new AppError(404, "NOT_FOUND", "Comment not found");

        // Replace the stored mentions with the new set.
        await tx.delete(commentMentions).where(eq(commentMentions.commentId, commentId));
        if (mentionIds.length > 0) {
            await tx
                .insert(commentMentions)
                .values(mentionIds.map((mentionedId) => ({ commentId, userId: mentionedId })));
        }

        // ALL current mentions go in the event. The notification step dedupes, so only people
        // who were NOT mentioned before are notified.
        const [card] = await tx.select().from(comments).where(eq(comments.id, commentId)).limit(1);
        void card;
        await recordEvent(tx, scopeOf(ctx), {
            type: "comment.updated",
            data: {
                cardId: row.cardId,
                cardTitle: await cardTitleOf(tx, row.cardId),
                commentId,
                excerpt: toExcerpt(row.body),
                mentionedUserIds: mentionIds,
            },
        });

        return toCommentSummary(row, mentionIds);
    });

    publishBoardEvent(ctx.board.id, { type: "comment.updated", comment });
    return comment;
}

// ---------------------------------------------------------------
// DELETE (the author, or an owner as a moderator)
// ---------------------------------------------------------------
export async function deleteComment(userId: string, commentId: string): Promise<void> {
    const ctx = await requireCommentAccess(userId, commentId);

    const isAuthor = ctx.comment.authorId === userId;
    if (!isAuthor && !can(ctx.role, "comment:moderate")) {
        throw forbidden("You can only delete your own comments");
    }
    if (ctx.board.archivedAt)
        throw conflict("This board is archived and read-only", "BOARD_ARCHIVED");

    await db.delete(comments).where(eq(comments.id, commentId)); // mentions go with it (cascade)
    publishBoardEvent(ctx.board.id, {
        type: "comment.deleted",
        commentId,
        cardId: ctx.comment.cardId,
    });
}

// A small helper: the card's CURRENT title (for the event's snapshot).
import { cards } from "../../db/schema";
import type { DbExecutor } from "../../db/client";
async function cardTitleOf(executor: DbExecutor, cardId: string): Promise<string> {
    const [row] = await executor
        .select({ title: cards.title })
        .from(cards)
        .where(eq(cards.id, cardId))
        .limit(1);
    return row?.title ?? "";
}
