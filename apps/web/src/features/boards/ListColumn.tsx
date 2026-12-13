import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useDroppable } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import type { BoardListSummary, CardSummary, LabelSummary } from "@flowboard/shared";
import { useCreateCard } from "@/features/cards/hooks";
import { cn } from "@/lib/cn";
import { Button } from "@/ui/Button";
import { useToast } from "@/ui/Toast";
import { AddItemForm } from "./AddItemForm";
import { columnDropId, listSortId, type DragData } from "./dnd/dndModel";
import { SortableCard } from "./dnd/SortableCard";
import { useDeleteList, useRenameList } from "./hooks";
import { InlineEditableText } from "./InlineEditableText";

interface ListColumnProps {
    boardId: string;
    list: BoardListSummary;
    cards: CardSummary[]; // already in DISPLAY order (draft or cache)
    labelsById: Map<string, LabelSummary>;
    pendingCardIds: Set<string>;
    canWrite: boolean;
    onOpenCard: (cardId: string) => void;
}

export function ListColumn({
    boardId,
    list,
    cards,
    labelsById,
    pendingCardIds,
    canWrite,
    onOpenCard,
}: ListColumnProps) {
    const toast = useToast();
    const renameList = useRenameList(boardId);
    const deleteList = useDeleteList(boardId);
    const createCard = useCreateCard(boardId);

    // The whole column can be reordered among the other columns...
    const sortable = useSortable({
        id: listSortId(list.id),
        data: { type: "list", listId: list.id } satisfies DragData,
        disabled: !canWrite,
    });

    // ...and its body is a place where cards can be dropped (also when it is empty).
    const droppable = useDroppable({
        id: columnDropId(list.id),
        data: { type: "column", listId: list.id } satisfies DragData,
    });

    const handleDelete = () => {
        if (!window.confirm(`Delete "${list.title}" and all ${cards.length} of its cards?`)) return;
        deleteList.mutate(list.id, { onError: () => toast.error("Could not delete the list.") });
    };

    return (
        <section
            ref={sortable.setNodeRef}
            aria-label={list.title}
            style={{
                transform: CSS.Translate.toString(sortable.transform),
                transition: sortable.transition,
            }}
            className={cn(
                "flex max-h-full w-72 shrink-0 flex-col rounded-lg bg-slate-100 p-2",
                sortable.isDragging && "opacity-60",
            )}
        >
            <header className="mb-2 flex items-center gap-1 px-1">
                {canWrite && (
                    // ONLY this handle starts a list drag, so clicking the title still renames it.
                    <button
                        type="button"
                        ref={sortable.setActivatorNodeRef}
                        aria-label={`Drag list ${list.title}`}
                        className="cursor-grab touch-manipulation rounded px-1 text-slate-400 hover:bg-slate-200"
                        {...sortable.attributes}
                        {...sortable.listeners}
                    >
                        ⠿
                    </button>
                )}

                <InlineEditableText
                    value={list.title}
                    disabled={!canWrite}
                    className="flex-1 font-semibold"
                    onSave={(title) =>
                        renameList.mutateAsync({ listId: list.id, title }).then(
                            () => undefined,
                            () => toast.error("Could not rename the list."),
                        )
                    }
                />

                {canWrite && (
                    <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete list ${list.title}`}
                        onClick={handleDelete}
                    >
                        ✕
                    </Button>
                )}
            </header>

            {/* The drop zone + the ordered cards */}
            <div ref={droppable.setNodeRef} className="min-h-8 space-y-2 overflow-y-auto">
                <SortableContext
                    items={cards.map((card) => card.id)}
                    strategy={verticalListSortingStrategy}
                >
                    {cards.map((card) => (
                        <SortableCard
                            key={card.id}
                            card={card}
                            labelsById={labelsById}
                            pending={pendingCardIds.has(card.id)}
                            canWrite={canWrite}
                            onOpen={onOpenCard}
                        />
                    ))}
                </SortableContext>
            </div>

            {canWrite && (
                <div className="mt-2">
                    <AddItemForm
                        label="Add a card"
                        placeholder="Card title"
                        maxLength={200}
                        onAdd={(title) => createCard.mutateAsync({ listId: list.id, title })}
                    />
                </div>
            )}
        </section>
    );
}
