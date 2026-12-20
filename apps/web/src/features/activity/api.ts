import { ActivityEntrySchema } from "@flowboard/shared";
import { z } from "zod";
import { apiFetch } from "@/lib/http";

const ActivityPageResponse = z.object({
    items: z.array(ActivityEntrySchema),
    nextCursor: z.string().nullable(),
});

export const activityApi = {
    listPage: (boardId: string, cursor?: string) =>
        apiFetch(`/boards/${boardId}/activity`, {
            query: { limit: 20, cursor },
            schema: ActivityPageResponse,
        }),
};
