import { useMutation } from "@tanstack/react-query";
import type { UpdateCardInput } from "@flowboard/shared";
import { useInvalidateBoard } from "@/lib/queryHelpers";
import { cardsApi } from "./api";

export function useCreateCard(boardId: string) {
    const invalidate = useInvalidateBoard(boardId);
    return useMutation({
        mutationFn: (vars: { listId: string; title: string }) =>
            cardsApi.create(vars.listId, { title: vars.title }),
        onSettled: invalidate,
    });
}

export function useUpdateCard(boardId: string) {
    const invalidate = useInvalidateBoard(boardId);
    return useMutation({
        mutationFn: (vars: { cardId: string; input: UpdateCardInput }) =>
            cardsApi.update(vars.cardId, vars.input),
        onSettled: invalidate,
    });
}

export function useDeleteCard(boardId: string) {
    const invalidate = useInvalidateBoard(boardId);
    return useMutation({
        mutationFn: (cardId: string) => cardsApi.remove(cardId),
        onSettled: invalidate,
    });
}

export function useSetCardLabels(boardId: string) {
    const invalidate = useInvalidateBoard(boardId);
    return useMutation({
        mutationFn: (vars: { cardId: string; labelIds: string[] }) =>
            cardsApi.setLabels(vars.cardId, vars.labelIds),
        onSettled: invalidate,
    });
}

export function useSetCardAssignees(boardId: string) {
    const invalidate = useInvalidateBoard(boardId);
    return useMutation({
        mutationFn: (vars: { cardId: string; userIds: string[] }) =>
            cardsApi.setAssignees(vars.cardId, vars.userIds),
        onSettled: invalidate,
    });
}
