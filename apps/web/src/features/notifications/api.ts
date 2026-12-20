import { NotificationSchema } from "@flowboard/shared";
import { z } from "zod";
import { apiFetch, apiSend } from "@/lib/http";

const PageResponse = z.object({
    items: z.array(NotificationSchema),
    nextCursor: z.string().nullable(),
});
const CountResponse = z.object({ count: z.number().int().nonnegative() });

export const notificationsApi = {
    listPage: (cursor?: string) =>
        apiFetch("/notifications", { query: { limit: 15, cursor }, schema: PageResponse }),
    unreadCount: async () =>
        (await apiFetch("/notifications/unread-count", { schema: CountResponse })).count,
    markRead: (id: string) => apiSend(`/notifications/${id}/read`, { method: "POST" }),
    markAllRead: () => apiSend("/notifications/read-all", { method: "POST" }),
};
