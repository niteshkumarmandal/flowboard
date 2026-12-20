import { z } from "zod";
import {
    BoardListSummarySchema,
    BoardSummarySchema,
    CardSummarySchema,
    LabelSummarySchema,
} from "./boards";
import { CommentSchema, NotificationSchema } from "./collab";

const Uuid = z.uuid();

// The WebSocket lives at this path on the API (the browser reaches it as /api/ws through Vite's proxy).
export const WS_PATH = "/ws";

// Every REST request from the browser carries this header with a random id for This tab.
// The Server copies it into the events that request causes (so the tab can ignore its own echo.).
export const CLIENT_ID_HEADER = "x-client-id";

// Events
export const BoardEventSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("board.updated"), board: BoardSummarySchema }),
    z.object({ type: z.literal("board.deleted") }),
    // "Something big changed (for example positions were renumbered): please refetch."
    z.object({ type: z.literal("board.resync") }),

    z.object({ type: z.literal("list.created"), list: BoardListSummarySchema }),
    z.object({ type: z.literal("list.updated"), list: BoardListSummarySchema }),
    z.object({ type: z.literal("list.moved"), list: BoardListSummarySchema }),
    z.object({ type: z.literal("list.deleted"), listId: Uuid }),

    z.object({ type: z.literal("card.created"), card: CardSummarySchema }),
    z.object({ type: z.literal("card.updated"), card: CardSummarySchema }),
    z.object({ type: z.literal("card.moved"), card: CardSummarySchema }),
    z.object({ type: z.literal("card.deleted"), cardId: Uuid }),

    z.object({ type: z.literal("label.created"), label: LabelSummarySchema }),
    z.object({ type: z.literal("label.updated"), label: LabelSummarySchema }),
    z.object({ type: z.literal("label.deleted"), labelId: Uuid }),
    z.object({ type: z.literal("comment.created"), comment: CommentSchema }),
    z.object({ type: z.literal("comment.updated"), comment: CommentSchema }),
    z.object({ type: z.literal("comment.deleted"), commentId: Uuid, cardId: Uuid }),
    // "The activity feed has a new entry": clients with the feed open refetch it.
    z.object({ type: z.literal("activity.created") }),
]);

export type BoardEvent = z.infer<typeof BoardEventSchema>;

// Envelope: the event plus its metadata
export const BoardEnvelopeSchema = z.object({
    boardId: Uuid,
    seq: z.number().int().positive(), // assigned by Redis at publish time
    actorId: Uuid.nullable(), // null for system actions
    originClientId: z.string().nullable(), // null if the request had no client id
    ts: z.string(),
    event: BoardEventSchema,
});
export type BoardEnvelope = z.infer<typeof BoardEnvelopeSchema>;

// What a publisher builds: everything except `seq` (Redis assigns it atomically).
export type BoardEnvelopeDraft = Omit<BoardEnvelope, "seq">;

// WEBSOCKET MESSAGES

// Browser -> server
export const ClientMessageSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("ping") }),
    z.object({ type: z.literal("subscribe"), boardId: Uuid }),
    z.object({ type: z.literal("unsubscribe"), boardId: Uuid }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// Server -> browser
export const ServerMessageSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("hello"), connectionId: z.string(), instance: z.string() }),
    z.object({ type: z.literal("pong") }),
    z.object({ type: z.literal("subscribed"), boardId: Uuid, seq: z.number().int().nonnegative() }),
    z.object({ type: z.literal("unsubscribed"), boardId: Uuid }),
    z.object({ type: z.literal("event"), envelope: BoardEnvelopeSchema }),
    z.object({ type: z.literal("presence"), boardId: Uuid, userIds: z.array(Uuid) }),
    z.object({ type: z.literal("resync"), boardId: Uuid }),
    z.object({
        type: z.literal("error"),
        code: z.string(),
        message: z.string(),
        boardId: Uuid.optional(),
    }),
    z.object({ type: z.literal("notification"), notification: NotificationSchema }),
    z.object({ type: z.literal("notifications.resync") }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

// The REST call that gives the browser a one-time ticket
export const TicketResponseSchema = z.object({
    ticket: z.string(),
    expiresInSeconds: z.number(),
});
