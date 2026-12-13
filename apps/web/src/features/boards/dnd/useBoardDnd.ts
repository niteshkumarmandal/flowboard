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

// ---------------------------------------------------------------
// Collision detection: "which drop target is the dragged thing over?"
// ---------------------------------------------------------------
const collisionDetection: CollisionDetection = (args) => {
    const activeType = (args.active.data.current as DragData | undefined)?.type;

    // Dragging a LIST: only other lists count.
    if (activeType === "list") {
        return closestCenter({
            ...args,
            droppableContainers: args.droppableContainers.filter(
                (container) => (container.data.current as DragData | undefined)?.type === "list",
            ),
        });
    }

    // Dragging a CARD: only cards and columns count (not the list wrappers).
    const candidates = {
        ...args,
        droppableContainers: args.droppableContainers.filter((container) => {
            const type = (container.data.current as DragData | undefined)?.type;
            return type === "card" || type === "column";
        }),
    };

    const underPointer = pointerWithin(candidates); // mouse and touch: what is under the finger?
    return underPointer.length > 0 ? underPointer : closestCorners(candidates); // keyboard fallback
};

// After a keyboard drop, put focus back on the card (its element was re-created).
function focusCard(cardId: string): void {
    window.requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(`[data-card-id="${cardId}"]`)?.focus();
    });
}

export function useBoardDnd({ board, canWrite }: { board: BoardDetail; canWrite: boolean }) {
    const boardId = board.board.id;
    const moveCard = useMoveCard(boardId);
    const moveList = useMoveList(boardId);

    // ----- Sensors: WHEN does a drag start? -----
    const sensors = useSensors(
        // Mouse: only after moving 6 px, so a simple click still opens the card.
        useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
        // Touch: only after holding 200 ms, so swiping still scrolls the page.
        useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
        // Keyboard: Space starts. Enter is NOT a start key (it opens the card).
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
            keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
        }),
    );

    // ----- State -----
    const [draft, setDraft] = useState<Draft | null>(null); // the throwaway layout while dragging
    const [activeCardId, setActiveCardId] = useState<string | null>(null);
    const [activeListId, setActiveListId] = useState<string | null>(null);

    // After a drop we keep the draft on screen until the cache catches up (see 7.2).
    const awaitingBoard = useRef<BoardDetail | null>(null); // the board object at drop time
    const session = useRef(0); // increments for every drag, so late callbacks can be ignored

    const baseDraft = useMemo(() => buildDraft(board), [board]);
    const view = draft ?? baseDraft; // what the screen shows

    // The cache caught up with our optimistic update (the board object changed): drop the draft.
    useEffect(() => {
        if (awaitingBoard.current && awaitingBoard.current !== board) {
            awaitingBoard.current = null;
            setDraft(null);
        }
    }, [board]);

    // Safety net: when a mutation settles, clear the draft if it belongs to the drag that started it.
    const clearAfterSettle = (mySession: number) => {
        if (session.current === mySession && awaitingBoard.current) {
            awaitingBoard.current = null;
            setDraft(null);
        }
    };

    // ----- Events -----
    const handleDragStart = (event: DragStartEvent) => {
        if (!canWrite) return;
        const data = event.active.data.current as DragData | undefined;

        session.current += 1; // a new drag: previous late callbacks no longer matter
        awaitingBoard.current = null;
        setDraft(view); // start from exactly what is on screen now

        if (data?.type === "card") setActiveCardId(data.cardId);
        if (data?.type === "list") setActiveListId(data.listId);
    };

    const handleDragOver = (event: DragOverEvent) => {
        if (!canWrite) return;
        const { active, over } = event;
        const activeData = active.data.current as DragData | undefined;
        const overData = over?.data.current as DragData | undefined;

        // Only CARDS cross between lists. (Within one list, dnd-kit animates by itself.)
        if (!over || !overData || activeData?.type !== "card") return;

        setDraft((previous) => {
            if (!previous) return previous;

            const fromListId = findListOfCard(previous, activeData.cardId);
            let toListId: string | undefined;
            let insertIndex: number;

            if (overData.type === "card") {
                if (overData.cardId === activeData.cardId) return previous; // hovering over itself
                toListId = findListOfCard(previous, overData.cardId);
                const overIndex = toListId
                    ? (previous.columns[toListId]?.indexOf(overData.cardId) ?? -1)
                    : -1;

                // Over the LOWER half of that card? Then go after it, otherwise before it.
                const translated = active.rect.current.translated;
                const isBelow =
                    translated !== null && translated.top > over.rect.top + over.rect.height / 2;
                insertIndex = overIndex + (isBelow ? 1 : 0);
            } else if (overData.type === "column") {
                toListId = overData.listId; // over the column body (or an empty column): go to the end
                insertIndex = previous.columns[toListId]?.length ?? 0;
            } else {
                return previous; // over a list wrapper while dragging a card: ignore
            }

            // Same list: nothing to do now (the final order is settled on drop).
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

        // Not allowed, or dropped outside everything: discard the draft (snap back).
        if (!canWrite || !data || !over) {
            setDraft(null);
            return;
        }

        const overData = over.data.current as DragData | undefined;
        const mySession = session.current;

        // ----- A CARD was dropped -----
        if (data.type === "card") {
            // Inside one list the final order is decided now (dnd-kit's arrayMove semantics).
            const final =
                overData?.type === "card"
                    ? reorderCardInList(current, data.cardId, overData.cardId)
                    : current;

            const placement = getCardPlacement(final, data.cardId);
            const original = getCardPlacement(baseDraft, data.cardId); // where it was before the drag
            const stillExists = board.cards.some((card) => card.id === data.cardId);

            if (!placement || !original || !stillExists || samePlacement(placement, original)) {
                setDraft(null); // nothing changed: snap back
                return;
            }

            // A real change. Keep showing the draft until the optimistic cache update arrives.
            setDraft(final);
            awaitingBoard.current = board;

            moveCard.mutate(
                { cardId: data.cardId, listId: placement.listId, prevCardId: placement.prevCardId },
                { onSettled: () => clearAfterSettle(mySession) },
            );

            // Keyboard users: the card element was re-created, so give focus back.
            if (event.activatorEvent instanceof KeyboardEvent) focusCard(data.cardId);
            return;
        }

        // ----- A LIST was dropped -----
        if (data.type === "list") {
            if (overData?.type !== "list") {
                setDraft(null);
                return;
            }

            const final = reorderLists(current, data.listId, overData.listId);
            const placement = getListPlacement(final, data.listId);
            const original = getListPlacement(baseDraft, data.listId);

            if (!placement || !original || placement.prevListId === original.prevListId) {
                setDraft(null);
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

        setDraft(null);
    };

    // Escape (or any cancellation): throw the draft away.
    const handleDragCancel = () => {
        setActiveCardId(null);
        setActiveListId(null);
        setDraft(null);
        awaitingBoard.current = null;
    };

    return {
        sensors,
        collisionDetection,
        view, // the layout to DRAW: { listIds, columns }
        activeCardId, // the card being dragged (for the floating copy)
        activeListId,
        handlers: {
            onDragStart: handleDragStart,
            onDragOver: handleDragOver,
            onDragEnd: handleDragEnd,
            onDragCancel: handleDragCancel,
        },
    };
}
