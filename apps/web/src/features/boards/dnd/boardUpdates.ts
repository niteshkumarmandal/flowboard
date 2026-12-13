import { byPosition, computePlacement, type BoardDetail } from "@flowboard/shared";

export interface CardMove {
    cardId: string;
    listId: string; // the list the card ends up in (may be the same list)
    prevCardId: string | null; // the card it sits right after (null = at the top)
}

export interface ListMove {
    listId: string;
    prevListId: string | null; // the list it sits right after (null = first)
}

// Returns the board AS IT WOULD LOOK after moving a card. Never changes `board` itself.
export function applyCardMove(board: BoardDetail, move: CardMove): BoardDetail {
    const moving = board.cards.find((card) => card.id === move.cardId);
    const listExists = board.lists.some((list) => list.id === move.listId);
    if (!moving || !listExists) return board; // nothing sensible to do

    // The siblings: cards already in the target list, WITHOUT the card being moved.
    const siblings = board.cards
        .filter((card) => card.listId === move.listId && card.id !== move.cardId)
        .map((card) => ({ id: card.id, position: card.position }));

    let placement;
    try {
        placement = computePlacement(siblings, move.prevCardId);
    } catch {
        return board; // prevCardId is not in that list: ignore the impossible move
    }

    const { position, resets } = placement;

    const cards = board.cards
        .map((card) => {
            if (card.id === move.cardId) {
                return { ...card, listId: move.listId, position }; // the moved card (new object)
            }
            const renumbered = resets?.get(card.id); // rare: ties were repaired
            return renumbered ? { ...card, position: renumbered } : card; // otherwise the SAME object
        })
        .sort(byPosition); // keep the array sorted, because the UI relies on that

    return { ...board, cards };
}

// Same idea for reordering a list inside the board.
export function applyListMove(board: BoardDetail, move: ListMove): BoardDetail {
    const moving = board.lists.find((list) => list.id === move.listId);
    if (!moving) return board;

    const siblings = board.lists
        .filter((list) => list.id !== move.listId)
        .map((list) => ({ id: list.id, position: list.position }));

    let placement;
    try {
        placement = computePlacement(siblings, move.prevListId);
    } catch {
        return board;
    }

    const { position, resets } = placement;

    const lists = board.lists
        .map((list) => {
            if (list.id === move.listId) return { ...list, position };
            const renumbered = resets?.get(list.id);
            return renumbered ? { ...list, position: renumbered } : list;
        })
        .sort(byPosition);

    return { ...board, lists };
}
