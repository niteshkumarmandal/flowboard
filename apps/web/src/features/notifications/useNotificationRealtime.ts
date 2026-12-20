import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useRealtimeClient } from "@/features/realtime/RealtimeProvider";
import { queryKeys } from "@/lib/queryKeys";
import { useToast } from "@/ui/Toast";
import { notificationText } from "./notificationText";

export function useNotificationRealtime(): void {
    const client = useRealtimeClient();
    const queryClient = useQueryClient();
    const toast = useToast();

    useEffect(() => {
        if (!client) return;

        const refetch = () =>
            void queryClient.invalidateQueries({ queryKey: queryKeys.notifications });

        const stopLive = client.onNotification((notification) => {
            refetch(); // the server is the truth for the count and the list
            toast.info(notificationText(notification));
        });
        const stopResync = client.onNotificationsResync(refetch);

        return () => {
            stopLive();
            stopResync();
        };
    }, [client, queryClient, toast]);
}
