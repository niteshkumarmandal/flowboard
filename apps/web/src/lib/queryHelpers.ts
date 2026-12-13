import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { queryKeys } from "./queryKeys";

// Returns a function that marks one board's cached data as out of date, so it refetches.
// Every mutation that changes a list , card or label calls this when it finishes.
export function useInvalidateBoard(boardId: string) {
    const queryClient = useQueryClient();
    return useCallback(
        () => queryClient.invalidateQueries({ queryKey: queryKeys.board(boardId) }),
        [queryClient, boardId],
    );
}
