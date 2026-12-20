import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { commentsApi } from "./api";

export function useComments(cardId: string) {
    return useInfiniteQuery({
        queryKey: queryKeys.comments(cardId),
        queryFn: ({ pageParam }) => commentsApi.listPage(cardId, pageParam),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    });
}

function useInvalidateComments(cardId: string) {
    const queryClient = useQueryClient();
    return () => queryClient.invalidateQueries({ queryKey: queryKeys.comments(cardId) });
}

export function useCreateComment(cardId: string) {
    const invalidate = useInvalidateComments(cardId);
    return useMutation({
        mutationFn: (body: string) => commentsApi.create(cardId, body),
        onSuccess: invalidate,
    });
}

export function useUpdateComment(cardId: string) {
    const invalidate = useInvalidateComments(cardId);
    return useMutation({
        mutationFn: (vars: { commentId: string; body: string }) =>
            commentsApi.update(vars.commentId, vars.body),
        onSuccess: invalidate,
    });
}

export function useDeleteComment(cardId: string) {
    const invalidate = useInvalidateComments(cardId);
    return useMutation({
        mutationFn: (commentId: string) => commentsApi.remove(commentId),
        onSettled: invalidate,
    });
}
