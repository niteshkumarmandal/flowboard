import { extractMentionIds, makeMentionToken, toExcerpt } from "@flowboard/shared";
import { describe, expect, it } from "vitest";
import { uuid } from "@/test/fixtures";
import { applyMention, filterMembers, findMentionQuery } from "./mentionTyping";

const bob = { userId: uuid(1), name: "Bob Builder" };
const asha = { userId: uuid(2), name: "Asha Rao" };

describe("findMentionQuery", () => {
    it("finds an @word right before the caret", () => {
        expect(findMentionQuery("hello @bo", 9)).toEqual({ start: 6, query: "bo" });
    });

    it("works at the very start and right after the @", () => {
        expect(findMentionQuery("@", 1)).toEqual({ start: 0, query: "" });
        expect(findMentionQuery("@as", 3)).toEqual({ start: 0, query: "as" });
    });

    it("does not trigger inside an email address", () => {
        expect(findMentionQuery("write to me@exam", 16)).toBeNull();
    });

    it("does not trigger once the word is finished (a space after it)", () => {
        expect(findMentionQuery("@bob ", 5)).toBeNull();
    });

    it("only looks at the text BEFORE the caret", () => {
        expect(findMentionQuery("hi @bo and more", 6)).toEqual({ start: 3, query: "bo" });
    });
});

describe("filterMembers", () => {
    it("matches the start of any word of the name, case-insensitively", () => {
        expect(filterMembers([bob, asha], "bu")).toEqual([bob]); // "Builder"
        expect(filterMembers([bob, asha], "AS")).toEqual([asha]);
        expect(filterMembers([bob, asha], "")).toHaveLength(2);
    });

    it("limits the number of suggestions", () => {
        const many = Array.from({ length: 10 }, (_, i) => ({
            userId: uuid(i + 10),
            name: `Sam ${i}`,
        }));
        expect(filterMembers(many, "sa")).toHaveLength(6);
    });
});

describe("applyMention", () => {
    it("replaces the @word with a token and puts the caret after it", () => {
        const result = applyMention("hi @bo there", 6, { start: 3, query: "bo" }, bob);
        const token = `${makeMentionToken(bob.userId, bob.name)} `;
        expect(result.text).toBe(`hi ${token}there`);
        expect(result.caret).toBe(3 + token.length);
    });
});

describe("shared mention helpers", () => {
    it("extracts distinct, lowercased ids", () => {
        const body = `a ${makeMentionToken(bob.userId, "Bob")} b ${makeMentionToken(bob.userId, "Bobby")} c ${makeMentionToken(asha.userId, "Asha")}`;
        expect(extractMentionIds(body).sort()).toEqual([bob.userId, asha.userId].sort());
    });

    it("ignores malformed ids (they would crash a SQL query)", () => {
        expect(extractMentionIds("[@x](mention:not-a-uuid) [@y](mention:123)")).toEqual([]);
    });

    it("cannot be broken out of by a hostile name", () => {
        const token = makeMentionToken(bob.userId, "evil]( javascript:alert(1) [");
        expect(extractMentionIds(token)).toEqual([bob.userId]);
        expect(token).not.toContain("javascript:alert(1) [");
    });

    it("builds a short plain-text excerpt", () => {
        const body = `**Hello** ${makeMentionToken(bob.userId, "Bob")}, please review this ${"very ".repeat(60)}long text`;
        const excerpt = toExcerpt(body);
        expect(excerpt.startsWith("Hello @Bob, please review")).toBe(true);
        expect(excerpt.length).toBeLessThanOrEqual(140);
        expect(excerpt).not.toContain("**");
    });
});
