import type { Announcements, ScreenReaderInstructions } from "@dnd-kit/core";
import type { BoardDetail } from "@flowboard/shared";
import type { DragData } from "./dndModel";

export const screenReaderInstructions: ScreenReaderInstructions = {
    draggable:
        "To pick up a card or list, press Space. While dragging, use the arrow keys to move it. " +
        "Press Space to drop it, or Escape to cancel. Press Enter on a card to open it.",
};

export function createAnnouncements(board: BoardDetail): Announcements {
    // id -> human title lookups
    const cardTitle = new Map(board.cards.map((card) => [card.id, card.title]));
    const cardList = new Map(board.cards.map((card) => [card.id, card.listId]));
    const listTitle = new Map(board.lists.map((list) => [list.id, list.title]));

    const read = (data: unknown): DragData | undefined => data as DragData | undefined;

    // "card "Fix login"" or "list "Doing""
    const nameOf = (data: DragData | undefined): string => {
        if (!data) return "item";
        if (data.type === "card") return `card "${cardTitle.get(data.cardId) ?? "unknown"}"`;
        return `list "${listTitle.get(data.listId) ?? "unknown"}"`;
    };

    // Where is it? "over card "X" in list "Y"" / "over list "Y""
    const placeOf = (data: DragData | undefined): string => {
        if (!data) return "outside any list";
        if (data.type === "card") {
            const listId = cardList.get(data.cardId);
            const where = listId ? ` in list "${listTitle.get(listId) ?? "unknown"}"` : "";
            return `over card "${cardTitle.get(data.cardId) ?? "unknown"}"${where}`;
        }
        return `over list "${listTitle.get(data.listId) ?? "unknown"}"`;
    };

    return {
        onDragStart: ({ active }) => `Picked up ${nameOf(read(active.data.current))}.`,
        onDragOver: ({ active, over }) =>
            over
                ? `${nameOf(read(active.data.current))} is ${placeOf(read(over.data.current))}.`
                : undefined,
        onDragEnd: ({ active, over }) =>
            over
                ? `Dropped ${nameOf(read(active.data.current))} ${placeOf(read(over.data.current))}.`
                : `${nameOf(read(active.data.current))} was dropped outside a list and put back.`,
        onDragCancel: ({ active }) =>
            `Cancelled. ${nameOf(read(active.data.current))} was put back.`,
    };
}
