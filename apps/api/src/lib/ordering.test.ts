import { describe, expect, it } from "vitest";
import { appendPlacement, byPosition, computePlacement, type Positioned } from "./ordering";

// Helper: apply a placement result to a list and return ids in final order.
function applyPlacement(
    siblings: Positioned[],
    newId: string,
    placement: { position: string; resets: Map<string, string> | null },
): string[] {
    const items = siblings.map((s) => ({
        id: s.id,
        position: placement.resets?.get(s.id) ?? s.position, // use renumbered key if present
    }));
    items.push({ id: newId, position: placement.position });
    return items.sort(byPosition).map((i) => i.id);
}

describe("computePlacement", () => {
    const two: Positioned[] = [
        { id: "x", position: "a0" },
        { id: "y", position: "a1" },
    ];

    it("places the first item in an empty list", () => {
        const placement = computePlacement([], null);
        expect(placement.position).toBeTruthy();
        expect(placement.resets).toBeNull();
    });

    it("places an item at the top when prevId is null", () => {
        const placement = computePlacement(two, null);
        expect(applyPlacement(two, "new", placement)).toEqual(["new", "x", "y"]);
        expect(placement.resets).toBeNull(); // only ONE row is written
    });

    it("places an item between two others", () => {
        const placement = computePlacement(two, "x");
        expect(applyPlacement(two, "new", placement)).toEqual(["x", "new", "y"]);
        expect(placement.resets).toBeNull();
    });

    it("places an item after the last one", () => {
        const placement = computePlacement(two, "y");
        expect(applyPlacement(two, "new", placement)).toEqual(["x", "y", "new"]);
    });

    it("does not care about the order siblings are passed in", () => {
        const shuffled: Positioned[] = [two[1]!, two[0]!];
        const placement = computePlacement(shuffled, "x");
        expect(applyPlacement(shuffled, "new", placement)).toEqual(["x", "new", "y"]);
    });

    it("rejects a prevId that is not in the list", () => {
        expect(() => computePlacement(two, "ghost")).toThrow();
    });

    it("repairs ties by renumbering the whole list", () => {
        const tied: Positioned[] = [
            { id: "a", position: "a0" },
            { id: "b", position: "a0" }, // same key: a tie!
        ];
        const placement = computePlacement(tied, "a");
        expect(placement.resets).not.toBeNull();
        const finalOrder = applyPlacement(tied, "new", placement);
        // "a" was the earlier id, then the new item, then "b".
        expect(finalOrder).toEqual(["a", "new", "b"]);
    });

    it("supports many insertions at the same spot", () => {
        let items: Positioned[] = [
            { id: "first", position: "a0" },
            { id: "last", position: "a1" },
        ];
        // Always insert right after "first": the hardest case for key growth.
        for (let i = 0; i < 30; i++) {
            const placement = computePlacement(items, "first");
            items = [...items, { id: `n${i}`, position: placement.position }];
        }
        const ids = [...items].sort(byPosition).map((i) => i.id);
        expect(ids[0]).toBe("first");
        expect(ids.at(-1)).toBe("last");
        expect(new Set(items.map((i) => i.position)).size).toBe(items.length); // all unique
    });
});

describe("appendPlacement", () => {
    it("adds at the end", () => {
        const items: Positioned[] = [
            { id: "x", position: "a0" },
            { id: "y", position: "a1" },
        ];
        const placement = appendPlacement(items);
        expect(applyPlacement(items, "new", placement)).toEqual(["x", "y", "new"]);
    });
});
