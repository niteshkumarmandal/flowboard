import { CommentSchema } from "@flowboard/shared";
import { z } from "zod";
import { apiFetch, apiSend } from "@/lib/http";

const CommentResponse = z.object({ comment: CommentSchema });
const CommentsPageResponse = z.object({
    items: z.array(CommentSchema),
    nextCursor: z.string().nullable(),
});

export const commentsApi = {
    listPage: (cardId: string, cursor?: string) =>
        apiFetch(`/cards/${cardId}/comments`, {
            query: { limit: 10, cursor },
            schema: CommentsPageResponse,
        }),

    create: async (cardId: string, body: string) =>
        (
            await apiFetch(`/cards/${cardId}/comments`, {
                method: "POST",
                body: { body },
                schema: CommentResponse,
            })
        ).comment,

    update: async (commentId: string, body: string) =>
        (
            await apiFetch(`/comments/${commentId}`, {
                method: "PATCH",
                body: { body },
                schema: CommentResponse,
            })
        ).comment,

    remove: (commentId: string) => apiSend(`/comments/${commentId}`, { method: "DELETE" }),
};
