import { DndContext, DragOverlay } from "@dnd-kit/core";
import { SortableContext, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import type { BoardDetail, CardSummary, LabelSummary } from "@flowboard/shared";
import { useMemo } from "react";
import { useReducedMotion } from "@/lib/useReducedMotion";
import { AddItemForm } from "../AddItemForm";
import { CardItem } from "../CardItem";
import { useCreateList } from "../hooks";
import { ListColumn } from "../ListColumn";
import { createAnnouncements, screenReaderInstructions } from "./announcements";
import { listSortId } from "./dndModel";
import { usePendingCardIds } from "./moveHooks";
import { useBoardDnd } from "./useBoardDnd";

interface BoardCanvasProps {
    board: BoardDetail;
    canWrite: boolean;
    labelsById: Map<string, LabelSummary>;
    onOpenCard: (cardId: string) => void;
}

export function BoardCanvas({ board, canWrite, labelsById, onOpenCard }: BoardCanvasProps) {
    const boardId = board.board.id;
    const dnd = useBoardDnd({ board, canWrite });
    const createList = useCreateList(boardId);
    const pendingCardIds = usePendingCardIds(boardId);
    const reducedMotion = useReducedMotion();

    // Lookups by id. Rebuilt only when the board data changes.
    const cardsById = useMemo(
        () => new Map(board.cards.map((card) => [card.id, card])),
        [board.cards],
    );
    const listsById = useMemo(
        () => new Map(board.lists.map((list) => [list.id, list])),
        [board.lists],
    );
    const announcements = useMemo(() => createAnnouncements(board), [board]);

    const activeCard = dnd.activeCardId ? cardsById.get(dnd.activeCardId) : undefined;

    return (
        <DndContext
            sensors={dnd.sensors}
            collisionDetection={dnd.collisionDetection}
            accessibility={{ announcements, screenReaderInstructions }}
            {...dnd.handlers}
        >
            <div className="flex flex-1 items-start gap-4 overflow-x-auto px-6 pb-6">
                <SortableContext
                    items={dnd.view.listIds.map(listSortId)}
                    strategy={horizontalListSortingStrategy}
                >
                    {dnd.view.listIds.map((listId) => {
                        const list = listsById.get(listId);
                        if (!list) return null; // deleted while dragging

                        // ids from the draft -> real cards (skipping any that vanished)
                        const cards = (dnd.view.columns[listId] ?? [])
                            .map((id) => cardsById.get(id))
                            .filter((card): card is CardSummary => card !== undefined);

                        return (
                            <ListColumn
                                key={listId}
                                boardId={boardId}
                                list={list}
                                cards={cards}
                                labelsById={labelsById}
                                pendingCardIds={pendingCardIds}
                                canWrite={canWrite}
                                onOpenCard={onOpenCard}
                            />
                        );
                    })}
                </SortableContext>

                {canWrite && (
                    <div className="w-72 shrink-0 rounded-lg bg-slate-100/60 p-2">
                        <AddItemForm
                            label="Add a list"
                            placeholder="List title"
                            maxLength={80}
                            onAdd={(title) => createList.mutateAsync({ title })}
                        />
                    </div>
                )}
            </div>

            {/* The floating copy of the card under the pointer. */}
            <DragOverlay dropAnimation={reducedMotion ? null : undefined}>
                {activeCard ? <CardItem overlay card={activeCard} labelsById={labelsById} /> : null}
            </DragOverlay>
        </DndContext>
    );
}
