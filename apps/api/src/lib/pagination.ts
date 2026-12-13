import { z } from "zod";
import { badRequest } from "./errors";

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
