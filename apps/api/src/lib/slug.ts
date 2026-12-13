import { randomBytes } from "node:crypto";

export function makeSlug(name: string): string {
    const base = name
        .toLowerCase()
        .normalize("NFKD") // split accented letters: "é" -> "e" + accent mark
        .replace(/[\u0300-\u036f]/g, "") // remove the accent marks
        .replace(/[^a-z0-9]+/g, "-") // anything not a letter/digit becomes "-"
        .replace(/^-+|-+$/g, "") // trim leading/trailing "-"
        .slice(0, 40);

    // If the name had no usable characters (e.g. only emoji), fall back to "workspace".
    const safeBase = base.length > 0 ? base : "workspace";

    // 3 random bytes -> 6 hex characters, e.g. "a1b2c3"
    const suffix = randomBytes(3).toString("hex");
    return `${safeBase}-${suffix}`;
}
