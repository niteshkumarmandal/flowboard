import type { CardSummary } from "@flowboard/shared";
import { describe, expect, it } from "vitest";
import { groupCardsByList } from "./selectors";

const card = (id: string, listId: string): CardSummary => ({
    id,
    listId,
    boardId: "b",
    title: id,
    description: null,
    position: id,
    dueAt: null,
    version: 1,
    labelIds: [],
    assigneeIds: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
});

describe("groupCardsByList", () => {
    it("groups cards by list and keeps their relative order", () => {
        const grouped = groupCardsByList([card("a", "L1"), card("b", "L2"), card("c", "L1")]);

        expect(grouped.get("L1")?.map((c) => c.id)).toEqual(["a", "c"]);
        expect(grouped.get("L2")?.map((c) => c.id)).toEqual(["b"]);
    });

    it("returns an empty map for no cards", () => {
        expect(groupCardsByList([]).size).toBe(0);
    });
});
