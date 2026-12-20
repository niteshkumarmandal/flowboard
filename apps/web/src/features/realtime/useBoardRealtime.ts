import { useQueryClient } from "@tanstack/react-query";
import type { BoardDetail, BoardEnvelope } from "@flowboard/shared";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CLIENT_ID } from "@/lib/clientId";
import { dragGate } from "@/lib/dragGate";
import { queryKeys } from "@/lib/queryKeys";
import { useToast } from "@/ui/Toast";
import { applyBoardEvent } from "./applyBoardEvent";
import { useRealtimeClient } from "./RealtimeProvider";
import type { BoardSubscriber } from "./RealtimeClient";

// Keeps one board live. Returns the ids of the users currently watching it.
export function useBoardRealtime(boardId: string): { presence: string[] } {
    const client = useRealtimeClient();
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const toast = useToast();
    const [presence, setPresence] = useState<string[]>([]);

    useEffect(() => {
        if (!client || boardId === "") return;

        const boardKey = queryKeys.board(boardId);
        let queue: BoardEnvelope[] = []; // remote events that arrived while the user was dragging
        let resyncWanted = false;

        const refetch = () => void queryClient.invalidateQueries({ queryKey: boardKey });

        // Apply ONE event to the cache.
        const apply = (envelope: BoardEnvelope) => {
            const { event } = envelope;

            if (event.type === "board.resync") {
                refetch();
                return;
            }

            if (event.type === "board.deleted") {
                const workspaceId =
                    queryClient.getQueryData<BoardDetail>(boardKey)?.board.workspaceId;
                queryClient.removeQueries({ queryKey: boardKey });
                if (workspaceId) {
                    void queryClient.invalidateQueries({ queryKey: queryKeys.boards(workspaceId) });
                }
                toast.info("This board was deleted.");
                navigate(workspaceId ? `/w/${workspaceId}` : "/", { replace: true });
                return;
            }

            // Comments and the activity feed have their own caches: just refetch them.
            if (event.type === "comment.created" || event.type === "comment.updated") {
                void queryClient.invalidateQueries({
                    queryKey: queryKeys.comments(event.comment.cardId),
                });
                return;
            }
            if (event.type === "comment.deleted") {
                void queryClient.invalidateQueries({ queryKey: queryKeys.comments(event.cardId) });
                return;
            }
            if (event.type === "activity.created") {
                void queryClient.invalidateQueries({ queryKey: queryKeys.activity(boardId) });
                return;
            }

            // Everything else: patch the cached board (a no-op if the board is not cached).
            queryClient.setQueryData<BoardDetail>(boardKey, (old) =>
                old ? applyBoardEvent(old, event) : old,
            );
        };

        // Apply what was queued, in order, once the user is done dragging.
        const flush = () => {
            const queued = queue;
            queue = [];
            for (const envelope of queued) apply(envelope);
            if (resyncWanted) {
                resyncWanted = false;
                refetch();
            }
        };

        const subscriber: BoardSubscriber = {
            onEvent: (envelope) => {
                // Our OWN echo: the optimistic update already applied it. Applying it again could
                // undo a newer local change.
                if (envelope.originClientId === CLIENT_ID) return;

                if (dragGate.isBusy()) {
                    queue.push(envelope); // do not change the board under the user's hand
                    return;
                }
                apply(envelope);
            },
            onPresence: setPresence,
            onResync: () => {
                if (dragGate.isBusy()) {
                    resyncWanted = true;
                    return;
                }
                refetch();
            },
        };

        const unsubscribe = client.subscribeBoard(boardId, subscriber);
        const stopWatchingGate = dragGate.subscribe(() => {
            if (!dragGate.isBusy()) flush();
        });

        return () => {
            unsubscribe();
            stopWatchingGate();
            queue = [];
            setPresence([]);
        };
    }, [client, boardId, queryClient, navigate, toast]);

    return { presence };
}
