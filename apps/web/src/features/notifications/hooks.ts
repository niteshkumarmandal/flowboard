import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { notificationsApi } from "./api";

export function useUnreadCount() {
    return useQuery({
        queryKey: queryKeys.unreadCount,
        queryFn: () => notificationsApi.unreadCount(),
    });
}

// The list only loads when the bell is open.
export function useNotifications(enabled: boolean) {
    return useInfiniteQuery({
        queryKey: queryKeys.notificationList,
        queryFn: ({ pageParam }) => notificationsApi.listPage(pageParam),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
        enabled,
    });
}

export function useMarkRead() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: string) => notificationsApi.markRead(id),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications }),
    });
}

export function useMarkAllRead() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => notificationsApi.markAllRead(),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications }),
    });
}
