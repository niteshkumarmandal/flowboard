// [@Display Name](mention:<uuid>)
// Group 1 = the name text, group 2 = the user id. The id must be a REAL uuid shape.
const TOKEN_SOURCE =
    "\\[@([^\\]\\n]{1,80})\\]\\(mention:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\\)";

export const MENTION_HREF_PREFIX = "mention:";

// Build the text we insert into a comment when the user picks someone.
export function makeMentionToken(userId: string, name: string): string {
    const safeName =
        name
            .replace(/[[\]\n]/g, "")
            .trim()
            .slice(0, 80) || "user";
    return `[@${safeName}](mention:${userId})`;
}

// All DISTINCT user ids mentioned in a body, lowercased.
export function extractMentionIds(body: string): string[] {
    const ids = new Set<string>();
    for (const match of body.matchAll(new RegExp(TOKEN_SOURCE, "g"))) {
        const id = match[2];
        if (id) ids.add(id.toLowerCase());
    }
    return [...ids];
}

// A short, plain-text preview: mention tokens become "@Name", markdown symbols disappear.
export function toExcerpt(body: string, maxLength = 140): string {
    const plain = body
        .replace(new RegExp(TOKEN_SOURCE, "g"), "@$1")
        .replace(/[`*_>#~]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    return plain.length > maxLength ? `${plain.slice(0, maxLength - 1)}…` : plain;
}
