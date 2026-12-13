import type { CardSummary } from "@flowboard/shared";

// [card, card, card] -> Map { listId -> [cards of that list] }
// The input is already sorted by position, and we only append, so each list stays sorted.
export function groupCardsByList(cards: CardSummary[]): Map<string, CardSummary[]> {
    const byList = new Map<string, CardSummary[]>();
    for (const card of cards) {
        const existing = byList.get(card.listId);
        if (existing) existing.push(card);
        else byList.set(card.listId, [card]);
    }
    return byList;
}
