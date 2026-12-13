import {
    BoardDetailSchema,
    BoardListSummarySchema,
    BoardSummarySchema,
    LabelSummarySchema,
    type CreateLabelInput,
} from "@flowboard/shared";
import { z } from "zod";
import { apiFetch, apiSend } from "@/lib/http";

const BoardResponse = z.object({ board: BoardSummarySchema });
const ListResponse = z.object({ list: BoardListSummarySchema });
const LabelResponse = z.object({ label: LabelSummarySchema });
const BoardsPageResponse = z.object({
    items: z.array(BoardSummarySchema),
    nextCursor: z.string().nullable(),
});

const PAGE_SIZE = 12;

export const boardsApi = {
    // One page of boards. Pass the previous page's nextCursor to get the next page.
    listPage: (workspaceId: string, cursor?: string) =>
        apiFetch(`/workspaces/${workspaceId}/boards`, {
            query: { limit: PAGE_SIZE, cursor },
            schema: BoardsPageResponse,
        }),

    create: async (workspaceId: string, input: { title: string }) =>
        (
            await apiFetch(`/workspaces/${workspaceId}/boards`, {
                method: "POST",
                body: input,
                schema: BoardResponse,
            })
        ).board,

    detail: (boardId: string) => apiFetch(`/boards/${boardId}`, { schema: BoardDetailSchema }),

    createList: async (boardId: string, input: { title: string }) =>
        (
            await apiFetch(`/boards/${boardId}/lists`, {
                method: "POST",
                body: input,
                schema: ListResponse,
            })
        ).list,

    renameList: async (listId: string, input: { title: string }) =>
        (await apiFetch(`/lists/${listId}`, { method: "PATCH", body: input, schema: ListResponse }))
            .list,

    deleteList: (listId: string) => apiSend(`/lists/${listId}`, { method: "DELETE" }),

    createLabel: async (boardId: string, input: CreateLabelInput) =>
        (
            await apiFetch(`/boards/${boardId}/labels`, {
                method: "POST",
                body: input,
                schema: LabelResponse,
            })
        ).label,

    moveList: async (listId: string, input: { prevListId: string | null }) =>
        (
            await apiFetch(`/lists/${listId}/move`, {
                method: "POST",
                body: input,
                schema: ListResponse,
            })
        ).list,
};
