import { CardSummarySchema, type UpdateCardInput } from "@flowboard/shared";
import { z } from "zod";
import { apiFetch, apiSend } from "@/lib/http";

const CardResponse = z.object({ card: CardSummarySchema });

export const cardsApi = {
    create: async (listId: string, input: { title: string }) =>
        (
            await apiFetch(`/lists/${listId}/cards`, {
                method: "POST",
                body: input,
                schema: CardResponse,
            })
        ).card,

    // "input" contains the version we last saw + the changed fields.
    update: async (cardId: string, input: UpdateCardInput) =>
        (await apiFetch(`/cards/${cardId}`, { method: "PATCH", body: input, schema: CardResponse }))
            .card,

    remove: (cardId: string) => apiSend(`/cards/${cardId}`, { method: "DELETE" }),

    setLabels: async (cardId: string, labelIds: string[]) =>
        (
            await apiFetch(`/cards/${cardId}/labels`, {
                method: "PUT",
                body: { labelIds },
                schema: CardResponse,
            })
        ).card,

    setAssignees: async (cardId: string, userIds: string[]) =>
        (
            await apiFetch(`/cards/${cardId}/assignees`, {
                method: "PUT",
                body: { userIds },
                schema: CardResponse,
            })
        ).card,

    // Move a card: "put it in list <listId>, right after <prevCardId> (null = at the top)".
    move: async (cardId: string, input: { listId: string; prevCardId: string | null }) =>
        (
            await apiFetch(`/cards/${cardId}/move`, {
                method: "POST",
                body: input,
                schema: CardResponse,
            })
        ).card,
};
