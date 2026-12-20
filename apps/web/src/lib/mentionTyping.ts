// apps/web/src/lib/mentionTyping.ts
import { makeMentionToken } from "@flowboard/shared";

export interface MentionQuery {
    start: number; // index of the "@" character
    query: string; // what was typed after it
}

export interface MentionCandidate {
    userId: string;
    name: string;
}

// "@" at the start or after whitespace, then up to 30 non-space characters, right before the caret.
const TRIGGER = /(^|\s)@([^\s@[\]]{0,30})$/;

export function findMentionQuery(text: string, caret: number): MentionQuery | null {
    const beforeCaret = text.slice(0, caret);
    const match = TRIGGER.exec(beforeCaret);
    if (!match) return null;

    const query = match[2] ?? "";
    return { start: beforeCaret.length - query.length - 1, query };
}

// Members whose name (or any word of it) starts with what was typed. At most `limit`.
export function filterMembers(
    members: MentionCandidate[],
    query: string,
    limit = 6,
): MentionCandidate[] {
    const needle = query.toLowerCase();
    return members
        .filter((member) =>
            member.name
                .toLowerCase()
                .split(/\s+/)
                .some((word) => word.startsWith(needle)),
        )
        .slice(0, limit);
}

// Replace "@bo" (from the @ to the caret) with the mention token and a space.
export function applyMention(
    text: string,
    caret: number,
    mention: MentionQuery,
    member: MentionCandidate,
): { text: string; caret: number } {
    const token = `${makeMentionToken(member.userId, member.name)} `;
    const nextText = text.slice(0, mention.start) + token + text.slice(caret);
    return { text: nextText, caret: mention.start + token.length };
}
