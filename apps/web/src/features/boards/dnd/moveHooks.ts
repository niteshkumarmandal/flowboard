import { useMutation, useMutationState } from "@tanstack/react-query";
import { useMemo } from "react";
import { cardsApi } from "@/features/cards/api";
import { isApiError } from "@/lib/http";
import { mutationKeys } from "@/lib/queryKeys";
import { useOptimisticBoard } from "@/lib/useOptimisticBoard";
import { useToast } from "@/ui/Toast";
import { boardsApi } from "../api";
import { applyCardMove, applyListMove, type CardMove, type ListMove } from "./boardUpdates";

// A human sentence for the rollback toast.
export function describeMoveError(error: unknown, noun: "card" | "list"): string {
    if (isApiError(error)) {
        if (error.code === "BOARD_ARCHIVED") {
            return "This board was archived, so it is read-only now. Your move was undone.";
        }
        if (error.status === 404) {
            return `That ${noun} (or the place you dropped it) was deleted by someone else. Your move was undone.`;
        }
        if (error.status === 403) {
            return "You do not have permission to move things on this board. Your move was undone.";
        }
    }
    return `Could not move the ${noun}. It was put back where it was.`;
}

// ---------------------------------------------------------------
// Move a card
// ---------------------------------------------------------------
export function useMoveCard(boardId: string) {
    const optimistic = useOptimisticBoard(boardId);
    const toast = useToast();

    return useMutation({
        mutationKey: mutationKeys.moveCard(boardId),
        mutationFn: (move: CardMove) =>
            cardsApi.move(move.cardId, { listId: move.listId, prevCardId: move.prevCardId }),

        // 1) BEFORE the request: update the screen. The returned context goes to onError.
        onMutate: (move) => optimistic.apply((board) => applyCardMove(board, move)),

        // 2) The server said no: undo and explain.
        onError: (error, _move, context) => {
            optimistic.rollback(context);
            toast.error(describeMoveError(error, "card"));
        },

        // 3) Either way: converge to the server's truth (if we are the last move in flight).
        onSettled: () => optimistic.settle(),
    });
}

// ---------------------------------------------------------------
// Move a list
// ---------------------------------------------------------------
export function useMoveList(boardId: string) {
    const optimistic = useOptimisticBoard(boardId);
    const toast = useToast();

    return useMutation({
        mutationKey: mutationKeys.moveList(boardId),
        mutationFn: (move: ListMove) =>
            boardsApi.moveList(move.listId, { prevListId: move.prevListId }),
        onMutate: (move) => optimistic.apply((board) => applyListMove(board, move)),
        onError: (error, _move, context) => {
            optimistic.rollback(context);
            toast.error(describeMoveError(error, "list"));
        },
        onSettled: () => optimistic.settle(),
    });
}

// ---------------------------------------------------------------
// Which cards are being saved right now? (for a subtle "Saving..." hint)
// ---------------------------------------------------------------
export function usePendingCardIds(boardId: string): Set<string> {
    const pendingMoves = useMutationState({
        filters: {
            mutationKey: mutationKeys.moveCard(boardId),
            status: "pending",
        },
        // "variables" is whatever we passed to mutate(): our CardMove.
        select: (mutation) => (mutation.state.variables as CardMove | undefined)?.cardId,
    });

    return useMemo(
        () => new Set(pendingMoves.filter((id): id is string => id !== undefined)),
        [pendingMoves],
    );
}
