import { byPosition, type BoardDetail, type BoardEvent, type Positioned } from "@flowboard/shared";

// "Replace the item with the same id, or add it" and keep the array sorted.
// Applying it twice gives the same result (idempotent).
function upsertSorted<T extends Positioned>(items: T[], item: T): T[] {
    const exists = items.some((existing) => existing.id === item.id);
    const next = exists
        ? items.map((existing) => (existing.id === item.id ? item : existing))
        : [...items, item];
    return next.sort(byPosition);
}

export function applyBoardEvent(board: BoardDetail, event: BoardEvent): BoardDetail {
    switch (event.type) {
        case "board.updated":
            return { ...board, board: event.board };

        // These two are handled by the hook (navigate away / refetch), not by patching.
        case "board.deleted":
        case "board.resync":
        case "comment.created":
        case "comment.updated":
        case "comment.deleted":
        case "activity.created":
            return board;

        case "list.created":
        case "list.updated":
        case "list.moved":
            return { ...board, lists: upsertSorted(board.lists, event.list) };

        case "list.deleted":
            return {
                ...board,
                lists: board.lists.filter((list) => list.id !== event.listId),
                cards: board.cards.filter((card) => card.listId !== event.listId), // its cards go with it
            };

        case "card.created":
        case "card.moved":
            return { ...board, cards: upsertSorted(board.cards, event.card) };

        case "card.updated": {
            const existing = board.cards.find((card) => card.id === event.card.id);
            // Our copy is NEWER than this event: it is old news, ignore it.
            if (existing && existing.version > event.card.version) return board;
            return { ...board, cards: upsertSorted(board.cards, event.card) };
        }

        case "card.deleted":
            if (!board.cards.some((card) => card.id === event.cardId)) return board; // already gone
            return { ...board, cards: board.cards.filter((card) => card.id !== event.cardId) };

        case "label.created":
        case "label.updated": {
            const exists = board.labels.some((label) => label.id === event.label.id);
            const labels = exists
                ? board.labels.map((label) => (label.id === event.label.id ? event.label : label))
                : [...board.labels, event.label];
            return { ...board, labels };
        }

        case "label.deleted":
            return {
                ...board,
                labels: board.labels.filter((label) => label.id !== event.labelId),
                // Also strip the label from every card that had it (the database cascade did the same).
                cards: board.cards.map((card) =>
                    card.labelIds.includes(event.labelId)
                        ? { ...card, labelIds: card.labelIds.filter((id) => id !== event.labelId) }
                        : card,
                ),
            };

        default: {
            // If a new event type is added to the schema and not handled above,
            // this line stops TypeScript from compiling. The compiler is the checklist.
            const unhandled: never = event;
            void unhandled;
            return board;
        }
    }
}
