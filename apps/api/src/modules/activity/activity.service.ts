import { and, desc, eq } from "drizzle-orm";
import { DomainEventSchema, type ActivityEntry, type PageQuerySchema } from "@flowboard/shared";
import type { z } from "zod";
import { assertCan } from "../../authz/policy";
import { db } from "../../db/client";
import { activity } from "../../db/schema";
import { logger } from "../../lib/logger";
import { afterCursor, toPage } from "../../lib/pagination";
import { requireBoardAccess } from "../boards/board.access";

export async function listActivity(
    userId: string,
    boardId: string,
    query: z.infer<typeof PageQuerySchema>,
): Promise<{ items: ActivityEntry[]; nextCursor: string | null }> {
    const ctx = await requireBoardAccess(userId, boardId);
    assertCan(ctx.role, "board:read");

    const rows = await db
        .select()
        .from(activity)
        .where(
            and(
                eq(activity.boardId, boardId),
                afterCursor(activity.createdAt, activity.id, query.cursor),
            ),
        )
        .orderBy(desc(activity.createdAt), desc(activity.id))
        .limit(query.limit + 1);

    const page = toPage(rows, query.limit);

    const items: ActivityEntry[] = [];
    for (const row of page.items) {
        const event = DomainEventSchema.safeParse({ type: row.type, data: row.data });
        if (!event.success) {
            logger.warn(
                { activityId: row.id },
                "skipping an activity row that no longer matches the schema",
            );
            continue;
        }
        items.push({
            id: row.id,
            boardId: row.boardId,
            actorId: row.actorId,
            createdAt: row.createdAt.toISOString(),
            event: event.data,
        });
    }
    return { items, nextCursor: page.nextCursor };
}
