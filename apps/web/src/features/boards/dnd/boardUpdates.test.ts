import { describe, expect, it } from "vitest";
import { IDS, makeBoard, titlesIn } from "@/test/fixtures";
import { applyCardMove, applyListMove } from "./boardUpdates";

describe("applyCardMove", () => {
    it("reorders a card inside its list", () => {
        // To do: A, B, C  ->  put C right after A
        const next = applyCardMove(makeBoard(), {
            cardId: IDS.c,
            listId: IDS.todo,
            prevCardId: IDS.a,
        });
        expect(titlesIn(next, IDS.todo)).toEqual(["A", "C", "B"]);
    });

    it("moves a card to the TOP of another list", () => {
        const next = applyCardMove(makeBoard(), {
            cardId: IDS.a,
            listId: IDS.done,
            prevCardId: null,
        });
        expect(titlesIn(next, IDS.done)).toEqual(["A", "D"]);
        expect(titlesIn(next, IDS.todo)).toEqual(["B", "C"]);
    });

    it("moves a card to the END of another list", () => {
        const next = applyCardMove(makeBoard(), {
            cardId: IDS.a,
            listId: IDS.done,
            prevCardId: IDS.d,
        });
        expect(titlesIn(next, IDS.done)).toEqual(["D", "A"]);
    });

    it("does NOT mutate the original board", () => {
        const board = makeBoard();
        const snapshot = JSON.parse(JSON.stringify(board));
        applyCardMove(board, { cardId: IDS.c, listId: IDS.done, prevCardId: null });
        expect(board).toEqual(snapshot); // rollback relies on the old board staying intact
    });

    it("reuses the SAME objects for cards it did not touch (cheap re-renders)", () => {
        const board = makeBoard();
        const next = applyCardMove(board, { cardId: IDS.c, listId: IDS.todo, prevCardId: IDS.a });
        const untouchedBefore = board.cards.find((c) => c.id === IDS.d);
        const untouchedAfter = next.cards.find((c) => c.id === IDS.d);
        expect(untouchedAfter).toBe(untouchedBefore); // same reference
    });

    it("keeps the cards array sorted by position", () => {
        const next = applyCardMove(makeBoard(), {
            cardId: IDS.c,
            listId: IDS.todo,
            prevCardId: null,
        });
        const positions = next.cards.filter((c) => c.listId === IDS.todo).map((c) => c.position);
        expect([...positions].sort()).toEqual(positions);
    });

    it("returns the very same board for an impossible move", () => {
        const board = makeBoard();
        // prevCardId D is in 'Done', but we ask to place the card in 'To do'
        expect(applyCardMove(board, { cardId: IDS.a, listId: IDS.todo, prevCardId: IDS.d })).toBe(
            board,
        );
        // unknown card
        expect(applyCardMove(board, { cardId: "nope", listId: IDS.todo, prevCardId: null })).toBe(
            board,
        );
        // unknown list
        expect(applyCardMove(board, { cardId: IDS.a, listId: "nope", prevCardId: null })).toBe(
            board,
        );
    });
});

describe("applyListMove", () => {
    it("moves a list to the front", () => {
        const next = applyListMove(makeBoard(), { listId: IDS.done, prevListId: null });
        expect(next.lists.map((l) => l.title)).toEqual(["Done", "To do"]);
    });

    it("moves a list to the end", () => {
        const next = applyListMove(makeBoard(), { listId: IDS.todo, prevListId: IDS.done });
        expect(next.lists.map((l) => l.title)).toEqual(["Done", "To do"]);
    });

    it("does not mutate the original board", () => {
        const board = makeBoard();
        const snapshot = JSON.parse(JSON.stringify(board));
        applyListMove(board, { listId: IDS.todo, prevListId: IDS.done });
        expect(board).toEqual(snapshot);
    });
});
