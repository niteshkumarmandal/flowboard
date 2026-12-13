import { useQueryClient } from "@tanstack/react-query";
import type { BoardDetail } from "@flowboard/shared";
import { useCallback, useMemo } from "react";
import { mutationKeys, queryKeys } from "./queryKeys";

// What onMutate hands to onError: the board as it was BEFORE our change.
export interface OptimisticContext {
    previous: BoardDetail | undefined;
}

export function useOptimisticBoard(boardId: string) {
    const queryClient = useQueryClient();

    // Step 1: cancel in-flight fetches, save a snapshot, rewrite the cache.
    const apply = useCallback(
        async (update: (board: BoardDetail) => BoardDetail): Promise<OptimisticContext> => {
            const key = queryKeys.board(boardId);

            // Must happen BEFORE we write: a fetch that finishes later would overwrite our change.
            await queryClient.cancelQueries({ queryKey: key });

            const previous = queryClient.getQueryData<BoardDetail>(key); // the snapshot
            queryClient.setQueryData<BoardDetail>(key, (old) => (old ? update(old) : old));
            return { previous };
        },
        [queryClient, boardId],
    );

    // Step 2 (only on failure): put the snapshot back.
    const rollback = useCallback(
        (context: OptimisticContext | undefined) => {
            if (context?.previous) {
                queryClient.setQueryData<BoardDetail>(queryKeys.board(boardId), context.previous);
            }
        },
        [queryClient, boardId],
    );

    // Step 3: after the mutation finishes (success OR failure), refetch the truth,
    // but ONLY if no other optimistic mutation on this board is still running.
    // Inside onSettled the current mutation still counts, so "1" means "just me".
    const settle = useCallback(() => {
        const inFlight = queryClient.isMutating({
            mutationKey: mutationKeys.boardOptimistic(boardId),
        });
        if (inFlight === 1) {
            return queryClient.invalidateQueries({ queryKey: queryKeys.board(boardId) });
        }
        return undefined;
    }, [queryClient, boardId]);

    return useMemo(() => ({ apply, rollback, settle }), [apply, rollback, settle]);
}
