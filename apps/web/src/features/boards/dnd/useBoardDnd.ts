import {
    KeyboardSensor,
    MouseSensor,
    TouchSensor,
    closestCenter,
    closestCorners,
    pointerWithin,
    useSensor,
    useSensors,
    type CollisionDetection,
    type DragEndEvent,
    type DragOverEvent,
    type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import type { BoardDetail } from "@flowboard/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { dragGate } from "@/lib/dragGate";
import {
    buildDraft,
    findListOfCard,
    getCardPlacement,
    getListPlacement,
    moveCardToList,
    reorderCardInList,
    reorderLists,
    samePlacement,
    type DragData,
    type Draft,
} from "./dndModel";
import { useMoveCard, useMoveList } from "./moveHooks";

const collisionDetection: CollisionDetection = (args) => {
    const activeType = (args.active.data.current as DragData | undefined)?.type;

    if (activeType === "list") {
        return closestCenter({
            ...args,
            droppableContainers: args.droppableContainers.filter(
                (container) => (container.data.current as DragData | undefined)?.type === "list",
            ),
        });
    }

    const candidates = {
        ...args,
        droppableContainers: args.droppableContainers.filter((container) => {
            const type = (container.data.current as DragData | undefined)?.type;
            return type === "card" || type === "column";
        }),
    };

    const underPointer = pointerWithin(candidates);
    return underPointer.length > 0 ? underPointer : closestCorners(candidates);
};

function focusCard(cardId: string): void {
    window.requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(`[data-card-id="${cardId}"]`)?.focus();
    });
}

export function useBoardDnd({ board, canWrite }: { board: BoardDetail; canWrite: boolean }) {
    const boardId = board.board.id;
    const moveCard = useMoveCard(boardId);
    const moveList = useMoveList(boardId);

    const sensors = useSensors(
        useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
            keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
        }),
    );

    const [draft, setDraft] = useState<Draft | null>(null);
    const [activeCardId, setActiveCardId] = useState<string | null>(null);
    const [activeListId, setActiveListId] = useState<string | null>(null);

    const awaitingBoard = useRef<BoardDetail | null>(null);
    const session = useRef(0);

    // ----- The drag gate (so remote events wait while we are busy) -----
    const gateHeld = useRef(false);
    const holdGate = () => {
        if (!gateHeld.current) {
            gateHeld.current = true;
            dragGate.begin();
        }
    };
    const releaseGate = () => {
        if (gateHeld.current) {
            gateHeld.current = false;
            dragGate.end();
        }
    };

    // Throw the draft away AND let remote events through again.
    const clearDraft = () => {
        awaitingBoard.current = null;
        setDraft(null);
        releaseGate();
    };

    // If this component disappears mid-drag, never leave the gate stuck.
    useEffect(() => {
        return () => {
            if (gateHeld.current) {
                gateHeld.current = false;
                dragGate.end();
            }
        };
    }, []);

    const baseDraft = useMemo(() => buildDraft(board), [board]);
    const view = draft ?? baseDraft;

    // The cache caught up with our optimistic update: the draft is no longer needed.
    useEffect(() => {
        if (awaitingBoard.current && awaitingBoard.current !== board) {
            awaitingBoard.current = null;
            setDraft(null);
            if (gateHeld.current) {
                gateHeld.current = false;
                dragGate.end();
            }
        }
    }, [board]);

    const clearAfterSettle = (mySession: number) => {
        if (session.current === mySession && awaitingBoard.current) clearDraft();
    };

    const handleDragStart = (event: DragStartEvent) => {
        if (!canWrite) return;
        const data = event.active.data.current as DragData | undefined;

        session.current += 1;
        awaitingBoard.current = null;
        holdGate(); // remote events now WAIT until we are done
        setDraft(view);

        if (data?.type === "card") setActiveCardId(data.cardId);
        if (data?.type === "list") setActiveListId(data.listId);
    };

    const handleDragOver = (event: DragOverEvent) => {
        if (!canWrite) return;
        const { active, over } = event;
        const activeData = active.data.current as DragData | undefined;
        const overData = over?.data.current as DragData | undefined;
        if (!over || !overData || activeData?.type !== "card") return;

        setDraft((previous) => {
            if (!previous) return previous;

            const fromListId = findListOfCard(previous, activeData.cardId);
            let toListId: string | undefined;
            let insertIndex: number;

            if (overData.type === "card") {
                if (overData.cardId === activeData.cardId) return previous;
                toListId = findListOfCard(previous, overData.cardId);
                const overIndex = toListId
                    ? (previous.columns[toListId]?.indexOf(overData.cardId) ?? -1)
                    : -1;
                const translated = active.rect.current.translated;
                const isBelow =
                    translated !== null && translated.top > over.rect.top + over.rect.height / 2;
                insertIndex = overIndex + (isBelow ? 1 : 0);
            } else if (overData.type === "column") {
                toListId = overData.listId;
                insertIndex = previous.columns[toListId]?.length ?? 0;
            } else {
                return previous;
            }

            if (!fromListId || !toListId || fromListId === toListId) return previous;
            return moveCardToList(previous, activeData.cardId, toListId, insertIndex);
        });
    };

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;
        const data = active.data.current as DragData | undefined;
        const current = draft ?? baseDraft;

        setActiveCardId(null);
        setActiveListId(null);

        if (!canWrite || !data || !over) {
            clearDraft();
            return;
        }

        const overData = over.data.current as DragData | undefined;
        const mySession = session.current;

        if (data.type === "card") {
            const final =
                overData?.type === "card"
                    ? reorderCardInList(current, data.cardId, overData.cardId)
                    : current;

            const placement = getCardPlacement(final, data.cardId);
            const original = getCardPlacement(baseDraft, data.cardId);
            const stillExists = board.cards.some((card) => card.id === data.cardId);

            if (!placement || !original || !stillExists || samePlacement(placement, original)) {
                clearDraft();
                return;
            }

            // A real change: keep the draft (and the gate) until the cache catches up.
            setDraft(final);
            awaitingBoard.current = board;

            moveCard.mutate(
                { cardId: data.cardId, listId: placement.listId, prevCardId: placement.prevCardId },
                { onSettled: () => clearAfterSettle(mySession) },
            );

            if (event.activatorEvent instanceof KeyboardEvent) focusCard(data.cardId);
            return;
        }

        if (data.type === "list") {
            if (overData?.type !== "list") {
                clearDraft();
                return;
            }

            const final = reorderLists(current, data.listId, overData.listId);
            const placement = getListPlacement(final, data.listId);
            const original = getListPlacement(baseDraft, data.listId);

            if (!placement || !original || placement.prevListId === original.prevListId) {
                clearDraft();
                return;
            }

            setDraft(final);
            awaitingBoard.current = board;

            moveList.mutate(
                { listId: data.listId, prevListId: placement.prevListId },
                { onSettled: () => clearAfterSettle(mySession) },
            );
            return;
        }

        clearDraft();
    };

    const handleDragCancel = () => {
        setActiveCardId(null);
        setActiveListId(null);
        clearDraft();
    };

    return {
        sensors,
        collisionDetection,
        view,
        activeCardId,
        activeListId,
        handlers: {
            onDragStart: handleDragStart,
            onDragOver: handleDragOver,
            onDragEnd: handleDragEnd,
            onDragCancel: handleDragCancel,
        },
    };
}
