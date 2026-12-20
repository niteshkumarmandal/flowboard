import { eq, inArray } from "drizzle-orm";
import { ACTIVITY_EVENT_TYPES, DomainEventSchema, type DomainEvent } from "@flowboard/shared";
import { db } from "../../db/client";
import { isForeignKeyViolation } from "../../db/errors";
import {
    activity,
    boards,
    notifications,
    outboxEvents,
    users,
    type OutboxRow,
} from "../../db/schema";
import { logger } from "../../lib/logger";
import { toNotificationSummary } from "../../modules/notifications/notifications.service";
import { publishBoardEvent } from "../../realtime/events";
import { pushNotification } from "../../realtime/notifications";

// ---------------------------------------------------------------
// The rules: WHO gets notified about WHAT
// ---------------------------------------------------------------
interface Recipient {
    userId: string;
    type: "mention" | "assigned";
    dedupeKey: string; // unique label for "this exact notification"
    cardId: string;
    cardTitle: string;
    commentId: string | null;
    excerpt: string | null;
}

export function recipientsFor(
    row: Pick<OutboxRow, "id" | "actorId">,
    event: DomainEvent,
): Recipient[] {
    switch (event.type) {
        case "card.assigned": {
            const { assigneeId, cardId, cardTitle } = event.data;
            if (assigneeId === row.actorId) return []; // never notify people about their own actions
            return [
                {
                    userId: assigneeId,
                    type: "assigned",
                    // Keyed by the EVENT: assign, unassign, assign again = two different events = two notifications.
                    dedupeKey: `assigned:${row.id}:${assigneeId}`,
                    cardId,
                    cardTitle,
                    commentId: null,
                    excerpt: null,
                },
            ];
        }

        case "comment.created":
        case "comment.updated": {
            const { commentId, cardId, cardTitle, excerpt, mentionedUserIds } = event.data;
            return mentionedUserIds
                .filter((userId) => userId !== row.actorId) // do not notify yourself
                .map((userId) => ({
                    userId,
                    type: "mention" as const,
                    // Keyed by the COMMENT and the person: editing a comment never re-notifies someone
                    // who was already notified, but a NEWLY added mention is notified once.
                    dedupeKey: `mention:${commentId}:${userId}`,
                    cardId,
                    cardTitle,
                    commentId,
                    excerpt,
                }));
        }

        default:
            return []; // every other event: activity only
    }
}

// ---------------------------------------------------------------
// Step 1: the activity feed (a projection of events)
// ---------------------------------------------------------------
async function projectActivity(row: OutboxRow, event: DomainEvent): Promise<void> {
    if (!ACTIVITY_EVENT_TYPES.has(event.type)) return;

    const inserted = await db
        .insert(activity)
        .values({
            eventId: row.id, // UNIQUE: a retry cannot create a second entry
            boardId: row.boardId,
            actorId: row.actorId,
            type: event.type,
            data: event.data,
            createdAt: row.createdAt, // the time it HAPPENED, not when the worker ran
        })
        .onConflictDoNothing({ target: activity.eventId })
        .returning({ id: activity.id });

    // Only if this run really created the entry: tell people who have the feed open.
    if (inserted.length > 0) publishBoardEvent(row.boardId, { type: "activity.created" });
}

// ---------------------------------------------------------------
// Step 2: notifications
// ---------------------------------------------------------------
async function createNotifications(row: OutboxRow, event: DomainEvent): Promise<void> {
    const recipients = recipientsFor(row, event);
    if (recipients.length === 0) return;

    // Only users that still exist (an account may have been deleted since).
    const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(
            inArray(
                users.id,
                recipients.map((r) => r.userId),
            ),
        );
    const existingIds = new Set(existing.map((user) => user.id));
    const valid = recipients.filter((r) => existingIds.has(r.userId));
    if (valid.length === 0) return;

    const [board] = await db
        .select({ title: boards.title })
        .from(boards)
        .where(eq(boards.id, row.boardId))
        .limit(1);
    if (!board) return; // the board is gone: nothing to notify about

    // Snapshot of the actor's name (so the notification stays readable if they rename themselves).
    let actorName: string | null = null;
    if (row.actorId) {
        const [actor] = await db
            .select({ name: users.name })
            .from(users)
            .where(eq(users.id, row.actorId))
            .limit(1);
        actorName = actor?.name ?? null;
    }

    const inserted = await db
        .insert(notifications)
        .values(
            valid.map((recipient) => ({
                userId: recipient.userId,
                type: recipient.type,
                actorId: row.actorId,
                actorName,
                workspaceId: row.workspaceId,
                boardId: row.boardId,
                cardId: recipient.cardId,
                commentId: recipient.commentId,
                cardTitle: recipient.cardTitle,
                boardTitle: board.title,
                excerpt: recipient.excerpt,
                dedupeKey: recipient.dedupeKey,
            })),
        )
        .onConflictDoNothing({ target: notifications.dedupeKey }) // the idempotency guard
        .returning();

    // `inserted` contains ONLY the rows that were really new: push those, and only those.
    for (const notification of inserted) {
        pushNotification(notification.userId, toNotificationSummary(notification));
    }
}

// ---------------------------------------------------------------
// The job handler
// ---------------------------------------------------------------
export async function handleDomainEvent(eventId: string): Promise<void> {
    const [row] = await db.select().from(outboxEvents).where(eq(outboxEvents.id, eventId)).limit(1);
    if (!row) {
        logger.warn({ eventId }, "outbox event not found (already pruned?): nothing to do");
        return;
    }

    const parsed = DomainEventSchema.safeParse({ type: row.type, data: row.payload });
    if (!parsed.success) {
        // An unknown or malformed event can NEVER succeed, so retrying is pointless.
        logger.error({ eventId, issues: parsed.error.issues }, "invalid domain event: skipping");
        return;
    }

    try {
        await projectActivity(row, parsed.data);
        await createNotifications(row, parsed.data);
    } catch (err) {
        // The board or card was deleted after the event was recorded: that is not an error to retry.
        if (isForeignKeyViolation(err)) {
            logger.info({ eventId }, "the board or card no longer exists: skipping");
            return;
        }
        throw err; // anything else: let BullMQ retry with backoff
    }
}
