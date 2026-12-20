import type { NotificationSummary } from "@flowboard/shared";
import type { NotificationRow } from "../../db/schema";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import type { NotificationsQuerySchema } from "@flowboard/shared";
import type { z } from "zod";
import { db } from "../../db/client";
import { notifications } from "../../db/schema";
import { notFound } from "../../lib/errors";
import { afterCursor, toPage } from "../../lib/pagination";

export function toNotificationSummary(row: NotificationRow): NotificationSummary {
    return {
        id: row.id,
        type: row.type,
        actorId: row.actorId,
        actorName: row.actorName,
        workspaceId: row.workspaceId,
        boardId: row.boardId,
        cardId: row.cardId,
        commentId: row.commentId,
        cardTitle: row.cardTitle,
        boardTitle: row.boardTitle,
        excerpt: row.excerpt,
        readAt: row.readAt ? row.readAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
    };
}

export async function listNotifications(
    userId: string,
    query: z.infer<typeof NotificationsQuerySchema>,
) {
    const rows = await db
        .select()
        .from(notifications)
        .where(
            and(
                eq(notifications.userId, userId), // ALWAYS scoped to me
                query.unread ? isNull(notifications.readAt) : undefined,
                afterCursor(notifications.createdAt, notifications.id, query.cursor),
            ),
        )
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .limit(query.limit + 1);

    const page = toPage(rows, query.limit);
    return { items: page.items.map(toNotificationSummary), nextCursor: page.nextCursor };
}

export async function countUnread(userId: string): Promise<number> {
    const [row] = await db
        .select({ value: count() })
        .from(notifications)
        .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    return row?.value ?? 0;
}

// Idempotent: marking something already read is fine. Someone else's id looks like "not found".
export async function markRead(userId: string, notificationId: string): Promise<void> {
    const updated = await db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
            and(
                eq(notifications.id, notificationId),
                eq(notifications.userId, userId),
                isNull(notifications.readAt),
            ),
        )
        .returning({ id: notifications.id });
    if (updated.length > 0) return;

    const [exists] = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
        .limit(1);
    if (!exists) throw notFound("Notification not found");
}

export async function markAllRead(userId: string): Promise<void> {
    await db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}
