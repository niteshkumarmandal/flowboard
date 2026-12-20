import { describe, expect, it } from "vitest";
import { IDS, makeBoard, titlesIn, uuid } from "@/test/fixtures";
import { applyBoardEvent } from "./applyBoardEvent";

const cardOf = (id: string) => {
    const found = makeBoard().cards.find((c) => c.id === id);
    if (!found) throw new Error("fixture card missing");
    return found;
};

describe("applyBoardEvent", () => {
    it("adds a created card in position order", () => {
        const newCard = { ...cardOf(IDS.a), id: uuid(99), title: "New", position: "a3" };
        const next = applyBoardEvent(makeBoard(), { type: "card.created", card: newCard });
        expect(titlesIn(next, IDS.todo)).toEqual(["A", "B", "C", "New"]);
    });

    it("is idempotent: applying the same event twice gives the same board", () => {
        const moved = { ...cardOf(IDS.c), position: "a0V" }; // between a0 and a1
        const event = { type: "card.moved", card: moved } as const;

        const once = applyBoardEvent(makeBoard(), event);
        const twice = applyBoardEvent(once, event);

        expect(twice).toEqual(once);
        expect(titlesIn(once, IDS.todo)).toEqual(["A", "C", "B"]);
    });

    it("moves a card to another list", () => {
        const moved = { ...cardOf(IDS.a), listId: IDS.done, position: "a1" };
        const next = applyBoardEvent(makeBoard(), { type: "card.moved", card: moved });
        expect(titlesIn(next, IDS.done)).toEqual(["D", "A"]);
        expect(titlesIn(next, IDS.todo)).toEqual(["B", "C"]);
    });

    it("ignores a STALE card.updated (older version than we have)", () => {
        const board = makeBoard();
        const current = { ...cardOf(IDS.a), version: 5, title: "Newest" };
        const withNewest = applyBoardEvent(board, { type: "card.updated", card: current });

        const stale = { ...cardOf(IDS.a), version: 3, title: "Old news" };
        const after = applyBoardEvent(withNewest, { type: "card.updated", card: stale });

        expect(after).toBe(withNewest); // unchanged: the very same object
    });

    it("deleting a list removes its cards", () => {
        const next = applyBoardEvent(makeBoard(), { type: "list.deleted", listId: IDS.todo });
        expect(next.lists.map((l) => l.id)).toEqual([IDS.done]);
        expect(next.cards.map((c) => c.id)).toEqual([IDS.d]);
    });

    it("deleting an unknown card changes nothing", () => {
        const board = makeBoard();
        expect(applyBoardEvent(board, { type: "card.deleted", cardId: uuid(77) })).toBe(board);
    });

    it("deleting a label strips it from every card", () => {
        const label = { id: uuid(50), boardId: IDS.board, name: "bug", color: "#ff0000" };
        let board = applyBoardEvent(makeBoard(), { type: "label.created", label });
        board = applyBoardEvent(board, {
            type: "card.updated",
            card: { ...cardOf(IDS.a), version: 2, labelIds: [label.id] },
        });
        expect(board.cards.find((c) => c.id === IDS.a)?.labelIds).toEqual([label.id]);

        const after = applyBoardEvent(board, { type: "label.deleted", labelId: label.id });

        expect(after.labels).toHaveLength(0);
        expect(after.cards.find((c) => c.id === IDS.a)?.labelIds).toEqual([]);
    });

    it("does not mutate the board it was given", () => {
        const board = makeBoard();
        const snapshot = JSON.parse(JSON.stringify(board));
        applyBoardEvent(board, { type: "list.deleted", listId: IDS.todo });
        expect(board).toEqual(snapshot);
    });

    it("leaves the board alone for comment and activity events (other caches handle those)", () => {
        const board = makeBoard();
        expect(applyBoardEvent(board, { type: "activity.created" })).toBe(board);
        expect(
            applyBoardEvent(board, { type: "comment.deleted", commentId: uuid(60), cardId: IDS.a }),
        ).toBe(board);
    });
});
