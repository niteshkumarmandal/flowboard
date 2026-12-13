import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateLabelInput } from "@flowboard/shared";
import { queryKeys } from "@/lib/queryKeys";
import { useInvalidateBoard } from "@/lib/queryHelpers";
import { boardsApi } from "./api";

// ---------------- queries ----------------

// Boards of a workspace, loaded page by page ("Load more").
export function useBoards(workspaceId: string) {
    return useInfiniteQuery({
        queryKey: queryKeys.boards(workspaceId),
        queryFn: ({ pageParam }) => boardsApi.listPage(workspaceId, pageParam),
        initialPageParam: undefined as string | undefined, // the first page has no cursor
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined, // undefined = no more pages
        enabled: workspaceId !== "",
    });
}

// The whole board: lists + cards + labels + my role.
export function useBoard(boardId: string) {
    return useQuery({
        queryKey: queryKeys.board(boardId),
        queryFn: () => boardsApi.detail(boardId),
        enabled: boardId !== "",
    });
}

// ---------------- mutations ----------------

export function useCreateBoard(workspaceId: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: { title: string }) => boardsApi.create(workspaceId, input),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.boards(workspaceId) }),
    });
}

export function useCreateList(boardId: string) {
    const invalidate = useInvalidateBoard(boardId);
    return useMutation({
        mutationFn: (input: { title: string }) => boardsApi.createList(boardId, input),
        onSettled: invalidate, // refetch whether it worked or not
    });
}

export function useRenameList(boardId: string) {
    const invalidate = useInvalidateBoard(boardId);
    return useMutation({
        mutationFn: (vars: { listId: string; title: string }) =>
            boardsApi.renameList(vars.listId, { title: vars.title }),
        onSettled: invalidate,
    });
}

export function useDeleteList(boardId: string) {
    const invalidate = useInvalidateBoard(boardId);
    return useMutation({
        mutationFn: (listId: string) => boardsApi.deleteList(listId),
        onSettled: invalidate,
    });
}

export function useCreateLabel(boardId: string) {
    const invalidate = useInvalidateBoard(boardId);
    return useMutation({
        mutationFn: (input: CreateLabelInput) => boardsApi.createLabel(boardId, input),
        onSettled: invalidate,
    });
}
