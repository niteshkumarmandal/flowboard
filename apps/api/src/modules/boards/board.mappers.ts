import type { BoardListSummary, BoardSummary, CardSummary, LabelSummary } from "@flowboard/shared";
import type { Board, CardRow, LabelRow, ListRow } from "../../db/schema";

export function toBoardSummary(board: Board): BoardSummary {
    return {
        id: board.id,
        workspaceId: board.workspaceId,
        title: board.title,
        description: board.description,
        archived: board.archivedAt !== null, // we expose a boolean, not the timestamp
        createdAt: board.createdAt.toISOString(),
    };
}

export function toListSummary(list: ListRow): BoardListSummary {
    return { id: list.id, boardId: list.boardId, title: list.title, position: list.position };
}

export function toLabelSummary(label: LabelRow): LabelSummary {
    return { id: label.id, boardId: label.boardId, name: label.name, color: label.color };
}

// A card needs its label ids and assignee ids too, so the caller passes them in.
export function toCardSummary(
    card: CardRow,
    labelIds: string[],
    assigneeIds: string[],
): CardSummary {
    return {
        id: card.id,
        boardId: card.boardId,
        listId: card.listId,
        title: card.title,
        description: card.description,
        position: card.position,
        dueAt: card.dueAt ? card.dueAt.toISOString() : null,
        version: card.version,
        labelIds,
        assigneeIds,
        createdAt: card.createdAt.toISOString(),
        updatedAt: card.updatedAt.toISOString(),
    };
}
