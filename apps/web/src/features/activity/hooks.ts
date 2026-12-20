import { useInfiniteQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { activityApi } from "./api";

export function useActivity(boardId: string, enabled: boolean) {
    return useInfiniteQuery({
        queryKey: queryKeys.activity(boardId),
        queryFn: ({ pageParam }) => activityApi.listPage(boardId, pageParam),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        enabled, // only fetch while the panel is open
    });
}
