import { describe, expect, it } from "vitest";
import { IDS, makeBoard } from "@/test/fixtures";
import {
    buildDraft,
    findListOfCard,
    getCardPlacement,
    getListPlacement,
    moveCardToList,
    reorderCardInList,
    reorderLists,
    samePlacement,
} from "./dndModel";

describe("buildDraft", () => {
    it("groups card ids by list, in order", () => {
        const draft = buildDraft(makeBoard());
        expect(draft.listIds).toEqual([IDS.todo, IDS.done]);
        expect(draft.columns[IDS.todo]).toEqual([IDS.a, IDS.b, IDS.c]);
        expect(draft.columns[IDS.done]).toEqual([IDS.d]);
    });
});

describe("moveCardToList", () => {
    it("moves a card into another list at an index", () => {
        const next = moveCardToList(buildDraft(makeBoard()), IDS.a, IDS.done, 0);
        expect(next.columns[IDS.todo]).toEqual([IDS.b, IDS.c]);
        expect(next.columns[IDS.done]).toEqual([IDS.a, IDS.d]);
    });

    it("clamps an out-of-range index to the end", () => {
        const next = moveCardToList(buildDraft(makeBoard()), IDS.a, IDS.done, 99);
        expect(next.columns[IDS.done]).toEqual([IDS.d, IDS.a]);
    });

    it("does not mutate the original draft", () => {
        const draft = buildDraft(makeBoard());
        const snapshot = JSON.parse(JSON.stringify(draft));
        moveCardToList(draft, IDS.a, IDS.done, 0);
        expect(draft).toEqual(snapshot);
    });

    it("ignores a target list that does not exist", () => {
        const draft = buildDraft(makeBoard());
        expect(moveCardToList(draft, IDS.a, "ghost", 0)).toBe(draft);
    });
});

describe("reorderCardInList", () => {
    it("moves a card to the position of the card it was dropped over", () => {
        const next = reorderCardInList(buildDraft(makeBoard()), IDS.a, IDS.c);
        expect(next.columns[IDS.todo]).toEqual([IDS.b, IDS.c, IDS.a]); // A took C's place
    });

    it("does nothing across different lists", () => {
        const draft = buildDraft(makeBoard());
        expect(reorderCardInList(draft, IDS.a, IDS.d)).toBe(draft);
    });
});

describe("placements", () => {
    it("a card in first position has prevCardId null", () => {
        expect(getCardPlacement(buildDraft(makeBoard()), IDS.a)).toEqual({
            listId: IDS.todo,
            prevCardId: null,
        });
    });

    it("otherwise prevCardId is the card above", () => {
        expect(getCardPlacement(buildDraft(makeBoard()), IDS.c)).toEqual({
            listId: IDS.todo,
            prevCardId: IDS.b,
        });
    });

    it("compares placements", () => {
        const original = getCardPlacement(buildDraft(makeBoard()), IDS.b);
        expect(original).not.toBeNull();
        if (!original) return;
        expect(samePlacement(original, { ...original })).toBe(true);
        expect(samePlacement(original, { ...original, prevCardId: null })).toBe(false);
    });

    it("round trip: drag A to the top of Done, then read the placement", () => {
        const moved = moveCardToList(buildDraft(makeBoard()), IDS.a, IDS.done, 0);
        expect(findListOfCard(moved, IDS.a)).toBe(IDS.done);
        expect(getCardPlacement(moved, IDS.a)).toEqual({ listId: IDS.done, prevCardId: null });
    });
});

describe("lists", () => {
    it("reorders lists and reports the placement", () => {
        const next = reorderLists(buildDraft(makeBoard()), IDS.done, IDS.todo);
        expect(next.listIds).toEqual([IDS.done, IDS.todo]);
        expect(getListPlacement(next, IDS.done)).toEqual({ prevListId: null });
        expect(getListPlacement(next, IDS.todo)).toEqual({ prevListId: IDS.done });
    });
});
