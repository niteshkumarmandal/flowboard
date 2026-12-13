import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

// Anything that has an id and a position key (a card, a list...).
export interface Positioned {
    id: string;
    position: string;
}

// A plain error (no HTTP knowledge). The API turns it into a 400 response;
// the browser's optimistic code simply ignores an impossible move.
export class PlacementError extends Error {
    readonly code = "INVALID_PLACEMENT";

    constructor(message: string) {
        super(message);
        this.name = "PlacementError";
    }
}

// Sort comparator: by position, then by id so ties are ALWAYS ordered the same way.
// "<" on strings compares raw character codes, which is what fractional indexing assumes.
// (NOT the database's locale-aware collation: that is why we never ORDER BY position in SQL.)
export function byPosition(a: Positioned, b: Positioned): number {
    if (a.position < b.position) return -1;
    if (a.position > b.position) return 1;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
}

export interface Placement {
    // The position key for the item being placed.
    position: string;
    // Only set when the siblings had to be renumbered (a rare tie repair): id -> new position.
    resets: Map<string, string> | null;
}

// "Place an item right AFTER the sibling with id prevId. prevId === null means: FIRST."
// `siblings` must NOT include the item being placed.
export function computePlacement(siblings: Positioned[], prevId: string | null): Placement {
    const sorted = [...siblings].sort(byPosition);

    // Index of the item that will sit directly before ours. -1 means "at the top".
    let beforeIndex = -1;
    if (prevId !== null) {
        beforeIndex = sorted.findIndex((s) => s.id === prevId);
        if (beforeIndex === -1) {
            throw new PlacementError("The item to place after was not found in this list");
        }
    }

    const before = beforeIndex >= 0 ? (sorted[beforeIndex]?.position ?? null) : null;
    const after = sorted[beforeIndex + 1]?.position ?? null;

    try {
        // Normal path: one new key between the neighbours. No other row changes.
        return { position: generateKeyBetween(before, after), resets: null };
    } catch {
        // Fallback: neighbours have equal or reversed keys (a tie). Renumber the whole list.
        const order: (string | null)[] = sorted.map((s) => s.id);
        order.splice(beforeIndex + 1, 0, null); // null marks where the new item goes

        const freshKeys = generateNKeysBetween(null, null, order.length);
        const resets = new Map<string, string>();
        let newPosition = "";

        order.forEach((id, index) => {
            const key = freshKeys[index];
            if (key === undefined) return; // cannot happen; keeps TypeScript happy
            if (id === null) newPosition = key;
            else resets.set(id, key);
        });

        return { position: newPosition, resets };
    }
}

// "Add an item at the END of the list."
export function appendPlacement(siblings: Positioned[]): Placement {
    const sorted = [...siblings].sort(byPosition);
    const last = sorted.at(-1);
    return computePlacement(sorted, last ? last.id : null);
}
