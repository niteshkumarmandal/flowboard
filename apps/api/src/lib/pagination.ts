import { z } from "zod";
import { badRequest } from "./errors";
import { and, eq, lt, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

export interface Cursor {
    createdAt: Date;
    id: string;
}

// What the JSON inside the cursor must look like.
const CursorSchema = z.object({
    t: z.iso.datetime(), // created as ISO text
    i: z.uuid(), // id
});

// Cursor -> opaque string
export function encodeCursor(cursor: Cursor): string {
    const json = JSON.stringify({ t: cursor.createdAt.toISOString(), i: cursor.id });
    return Buffer.from(json, "utf-8").toString("base64url");
}

// Opaque string -> Cursor (or a clean 400 if it is garbage)
export function decodeCursor(raw: string): Cursor {
    try {
        const json: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf-8"));
        const parsed = CursorSchema.parse(json);
        return { createdAt: new Date(parsed.t), id: parsed.i };
    } catch {
        throw badRequest("Invalid cursor", "INVALID_CURSOR");
    }
}

// "Rows that come AFTER this cursor" when ordering by (createdAt DESC, id DESC).
// Returns undefined for the first page (and() ignores undefined conditions).
export function afterCursor(
    createdAtColumn: PgColumn,
    idColumn: PgColumn,
    rawCursor: string | undefined,
): SQL | undefined {
    if (!rawCursor) return undefined;
    const cursor = decodeCursor(rawCursor);
    return or(
        lt(createdAtColumn, cursor.createdAt),
        and(eq(createdAtColumn, cursor.createdAt), lt(idColumn, cursor.id)),
    );
}

// We asked for limit + 1 rows. If we got the extra one, there is a next page.
export function toPage<T extends { createdAt: Date; id: string }>(
    rows: T[],
    limit: number,
): { items: T[]; nextCursor: string | null } {
    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items.at(-1);
    return {
        items,
        nextCursor:
            hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
    };
}
