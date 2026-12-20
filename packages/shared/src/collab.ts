import { z } from "zod";

const Uuid = z.uuid();

export const COMMENT_MAX_LENGTH = 5000;
export const MAX_MENTIONS_PER_COMMENT = 20;

// ---------------------------------------------------------------
// Paging (used by comments, activity and notifications)
// ---------------------------------------------------------------
export const PageQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().max(300).optional(),
});

export const NotificationsQuerySchema = PageQuerySchema.extend({
    unread: z
        .enum(["true", "false"])
        .default("false")
        .transform((value) => value === "true"),
});

// ---------------------------------------------------------------
// Comments
// ---------------------------------------------------------------
export const CommentSchema = z.object({
    id: Uuid,
    cardId: Uuid,
    authorId: Uuid.nullable(), // null if the author's account was deleted
    body: z.string(), // markdown, including mention tokens
    mentionIds: z.array(Uuid),
    createdAt: z.string(),
    editedAt: z.string().nullable(),
});
export type CommentSummary = z.infer<typeof CommentSchema>;

export const CommentBodySchema = z.object({
    body: z.string().trim().min(1, "Write something first").max(COMMENT_MAX_LENGTH),
});
export const CreateCommentSchema = CommentBodySchema;
export const UpdateCommentSchema = CommentBodySchema;

// ---------------------------------------------------------------
// Domain events: FACTS about what happened (written to the outbox)
// ---------------------------------------------------------------
const CardRef = { cardId: Uuid, cardTitle: z.string() };

export const DomainEventSchema = z.discriminatedUnion("type", [
    z.object({
        type: z.literal("card.created"),
        data: z.object({ ...CardRef, listTitle: z.string() }),
    }),
    z.object({
        type: z.literal("card.moved"),
        data: z.object({ ...CardRef, fromListTitle: z.string(), toListTitle: z.string() }),
    }),
    z.object({
        type: z.literal("card.updated"),
        data: z.object({ ...CardRef, fields: z.array(z.enum(["title", "description", "dueAt"])) }),
    }),
    z.object({ type: z.literal("card.deleted"), data: z.object({ cardTitle: z.string() }) }),
    z.object({
        type: z.literal("card.assigned"),
        data: z.object({ ...CardRef, assigneeId: Uuid }),
    }),
    z.object({
        type: z.literal("card.unassigned"),
        data: z.object({ ...CardRef, assigneeId: Uuid }),
    }),
    z.object({
        type: z.literal("comment.created"),
        data: z.object({
            ...CardRef,
            commentId: Uuid,
            excerpt: z.string(),
            mentionedUserIds: z.array(Uuid),
        }),
    }),
    z.object({
        type: z.literal("comment.updated"),
        data: z.object({
            ...CardRef,
            commentId: Uuid,
            excerpt: z.string(),
            mentionedUserIds: z.array(Uuid),
        }),
    }),
    z.object({ type: z.literal("list.created"), data: z.object({ listTitle: z.string() }) }),
    z.object({ type: z.literal("list.deleted"), data: z.object({ listTitle: z.string() }) }),
    z.object({ type: z.literal("board.archived"), data: z.object({}) }),
    z.object({ type: z.literal("board.unarchived"), data: z.object({}) }),
]);
export type DomainEvent = z.infer<typeof DomainEventSchema>;

// Which events appear in the activity feed.
export const ACTIVITY_EVENT_TYPES: ReadonlySet<DomainEvent["type"]> = new Set([
    "card.created",
    "card.moved",
    "card.updated",
    "card.deleted",
    "card.assigned",
    "card.unassigned",
    "comment.created",
    "list.created",
    "list.deleted",
    "board.archived",
    "board.unarchived",
]);

// ---------------------------------------------------------------
// Activity feed
// ---------------------------------------------------------------
export const ActivityEntrySchema = z.object({
    id: Uuid,
    boardId: Uuid,
    actorId: Uuid.nullable(),
    createdAt: z.string(),
    event: DomainEventSchema,
});
export type ActivityEntry = z.infer<typeof ActivityEntrySchema>;

// ---------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------
export const NotificationTypeSchema = z.enum(["mention", "assigned"]);

export const NotificationSchema = z.object({
    id: Uuid,
    type: NotificationTypeSchema,
    actorId: Uuid.nullable(),
    actorName: z.string().nullable(), // snapshot: how the actor was called at that moment
    workspaceId: Uuid,
    boardId: Uuid,
    cardId: Uuid,
    commentId: Uuid.nullable(),
    cardTitle: z.string(),
    boardTitle: z.string(),
    excerpt: z.string().nullable(),
    readAt: z.string().nullable(),
    createdAt: z.string(),
});
export type NotificationSummary = z.infer<typeof NotificationSchema>;
