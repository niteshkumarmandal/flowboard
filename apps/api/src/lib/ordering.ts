import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { badRequest } from "./errors";

// Anything that has an id and a position key (a card row, a list row...).
export interface Positioned {
  id: string;
  position: string;
}

// Sort comparator: by position first, then by id so that ties are ALWAYS ordered the
// same way. "<" on strings compares raw character codes, which is what we want
// (NOT the database's locale-aware collation: see the note above).
export function byPosition(a: Positioned, b: Positioned): number {
  if (a.position < b.position) return -1;
  if (a.position > b.position) return 1;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

export interface Placement {
  // The position key for the item we are placing.
  position: string;
  // Only set when we had to renumber the siblings: id -> new position.
  // The caller must save these in the same transaction. Normally null.
  resets: Map<string, string> | null;
}

// "Place a new/moved item right AFTER the sibling with id prevId.
//  prevId === null means: place it FIRST."
// `siblings` must NOT include the item being placed (when moving, filter it out first).
export function computePlacement(siblings: Positioned[], prevId: string | null): Placement {
  const sorted = [...siblings].sort(byPosition);

  // Find the index of the item that will sit directly before ours. -1 means "at the top".
  let beforeIndex = -1;
  if (prevId !== null) {
    beforeIndex = sorted.findIndex((s) => s.id === prevId);
    if (beforeIndex === -1) {
      throw badRequest("The item to place after was not found in this list", "INVALID_PLACEMENT");
    }
  }

  // The keys of our two future neighbours (null = no neighbour on that side).
  const before = beforeIndex >= 0 ? (sorted[beforeIndex]?.position ?? null) : null;
  const after = sorted[beforeIndex + 1]?.position ?? null;

  try {
    // The normal path: one new key between the neighbours. NO other row changes.
    return { position: generateKeyBetween(before, after), resets: null };
  } catch {
    // Fallback: neighbours have equal or reversed keys (a tie). Renumber the whole list.
    // We build the final ORDER (with a null marker where the new item goes),
    // then hand out fresh evenly spaced keys in that order.
    const order: (string | null)[] = sorted.map((s) => s.id);
    order.splice(beforeIndex + 1, 0, null);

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

// "Add a new item at the END of the list."
export function appendPlacement(siblings: Positioned[]): Placement {
  const sorted = [...siblings].sort(byPosition);
  const last = sorted.at(-1); // the final element, or undefined if the list is empty
  return computePlacement(sorted, last ? last.id : null);
}
