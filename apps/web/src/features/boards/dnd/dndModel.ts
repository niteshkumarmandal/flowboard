import type { BoardDetail } from "@flowboard/shared";

// ---------------------------------------------------------------
// Ids and data attached to draggable / droppable things
// ---------------------------------------------------------------

// Lists and their column drop-zones need DIFFERENT dnd ids (dnd-kit ids must be unique),
// so we prefix them. Cards use their plain uuid.
export const listSortId = (listId: string): string => `list:${listId}`;
export const columnDropId = (listId: string): string => `column:${listId}`;

// Every draggable/droppable carries one of these in its `data`.
// Handlers read data.type instead of guessing from id strings.
export type DragData =
    | { type: "card"; cardId: string; listId: string }
    | { type: "list"; listId: string }
    | { type: "column"; listId: string };

// ---------------------------------------------------------------
// The draft
// ---------------------------------------------------------------
export interface Draft {
    listIds: string[]; // lists in display order
    columns: Record<string, string[]>; // listId -> card ids in display order
}

// Build a draft from the real board.
// board.cards is already sorted by position, so pushing in order keeps each list sorted.
export function buildDraft(board: BoardDetail): Draft {
    const columns: Record<string, string[]> = {};
    for (const list of board.lists) columns[list.id] = [];
    for (const card of board.cards) {
        (columns[card.listId] ??= []).push(card.id);
    }
    return { listIds: board.lists.map((list) => list.id), columns };
}

// Which list is this card in (according to the draft)?
export function findListOfCard(draft: Draft, cardId: string): string | undefined {
    for (const [listId, cardIds] of Object.entries(draft.columns)) {
        if (cardIds.includes(cardId)) return listId;
    }
    return undefined;
}

// Move an element of an array from one index to another (returns a NEW array).
function moveItem<T>(items: T[], from: number, to: number): T[] {
    const next = [...items];
    const [item] = next.splice(from, 1);
    if (item === undefined) return items;
    next.splice(to, 0, item);
    return next;
}

// Take the card out of wherever it is and insert it into another list at an index.
// Used while dragging ACROSS lists. Returns a new draft (never mutates).
export function moveCardToList(
    draft: Draft,
    cardId: string,
    toListId: string,
    insertIndex: number,
): Draft {
    const columns: Record<string, string[]> = {};
    for (const [listId, ids] of Object.entries(draft.columns)) {
        columns[listId] = ids.filter((id) => id !== cardId); // remove from everywhere
    }

    const target = columns[toListId];
    if (!target) return draft; // the target list vanished: do nothing

    const index = Math.max(0, Math.min(insertIndex, target.length)); // clamp into range
    target.splice(index, 0, cardId);
    return { ...draft, columns };
}

// Reorder a card inside ITS list so it takes the place of `overCardId`.
// Same semantics as dnd-kit's arrayMove: the card ends up AT the over card's index.
export function reorderCardInList(draft: Draft, cardId: string, overCardId: string): Draft {
    const listId = findListOfCard(draft, cardId);
    if (!listId || listId !== findListOfCard(draft, overCardId)) return draft;

    const ids = draft.columns[listId];
    if (!ids) return draft;

    const from = ids.indexOf(cardId);
    const to = ids.indexOf(overCardId);
    if (from === -1 || to === -1 || from === to) return draft;

    return { ...draft, columns: { ...draft.columns, [listId]: moveItem(ids, from, to) } };
}

// Reorder the lists so `listId` takes the place of `overListId`.
export function reorderLists(draft: Draft, listId: string, overListId: string): Draft {
    const from = draft.listIds.indexOf(listId);
    const to = draft.listIds.indexOf(overListId);
    if (from === -1 || to === -1 || from === to) return draft;
    return { ...draft, listIds: moveItem(draft.listIds, from, to) };
}

// ---------------------------------------------------------------
// Turning the final draft into what we send to the server
// ---------------------------------------------------------------
export interface CardPlacement {
    listId: string;
    prevCardId: string | null; // the card right above, or null if first
}

export function getCardPlacement(draft: Draft, cardId: string): CardPlacement | null {
    const listId = findListOfCard(draft, cardId);
    if (!listId) return null;

    const ids = draft.columns[listId] ?? [];
    const index = ids.indexOf(cardId);
    return { listId, prevCardId: index > 0 ? (ids[index - 1] ?? null) : null };
}

export interface ListPlacement {
    prevListId: string | null;
}

export function getListPlacement(draft: Draft, listId: string): ListPlacement | null {
    const index = draft.listIds.indexOf(listId);
    if (index === -1) return null;
    return { prevListId: index > 0 ? (draft.listIds[index - 1] ?? null) : null };
}

// Did the card end up exactly where it started? (Then we send nothing.)
export function samePlacement(a: CardPlacement, b: CardPlacement): boolean {
    return a.listId === b.listId && a.prevCardId === b.prevCardId;
}
