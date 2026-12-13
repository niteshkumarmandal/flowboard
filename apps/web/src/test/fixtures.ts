import type { BoardDetail, CardSummary } from "@flowboard/shared";

// uuid(5) -> "00000000-0000-4000-8000-000000000005" (a valid UUID v4 shape)
export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const IDS = {
    board: uuid(1),
    workspace: uuid(2),
    todo: uuid(10),
    done: uuid(11),
    a: uuid(20),
    b: uuid(21),
    c: uuid(22),
    d: uuid(23),
};

const DATE = "2026-01-01T00:00:00.000Z";

function card(id: string, listId: string, position: string, title: string): CardSummary {
    return {
        id,
        boardId: IDS.board,
        listId,
        title,
        description: null,
        position,
        dueAt: null,
        version: 1,
        labelIds: [],
        assigneeIds: [],
        createdAt: DATE,
        updatedAt: DATE,
    };
}

// To do: A, B, C      Done: D
export function makeBoard(): BoardDetail {
    return {
        board: {
            id: IDS.board,
            workspaceId: IDS.workspace,
            title: "Test board",
            description: null,
            archived: false,
            createdAt: DATE,
        },
        lists: [
            { id: IDS.todo, boardId: IDS.board, title: "To do", position: "a0" },
            { id: IDS.done, boardId: IDS.board, title: "Done", position: "a1" },
        ],
        // Sorted by position, like the server returns them.
        cards: [
            card(IDS.a, IDS.todo, "a0", "A"),
            card(IDS.d, IDS.done, "a0", "D"),
            card(IDS.b, IDS.todo, "a1", "B"),
            card(IDS.c, IDS.todo, "a2", "C"),
        ],
        labels: [],
        role: "owner",
    };
}

// Titles of the cards in one list, in display order.
export function titlesIn(board: BoardDetail, listId: string): string[] {
    return board.cards.filter((c) => c.listId === listId).map((c) => c.title);
}
