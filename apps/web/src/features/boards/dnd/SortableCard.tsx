import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { CardSummary, LabelSummary } from "@flowboard/shared";
import { CardItem } from "../CardItem";
import type { DragData } from "./dndModel";

interface SortableCardProps {
    card: CardSummary;
    labelsById: Map<string, LabelSummary>;
    pending: boolean;
    canWrite: boolean;
    onOpen: (cardId: string) => void;
}

export function SortableCard({ card, labelsById, pending, canWrite, onOpen }: SortableCardProps) {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
        id: card.id,
        data: { type: "card", cardId: card.id, listId: card.listId } satisfies DragData,
        disabled: !canWrite, // viewers / archived boards: not draggable
    });

    return (
        <CardItem
            ref={setNodeRef}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            card={card}
            labelsById={labelsById}
            dragging={isDragging}
            pending={pending}
            data-card-id={card.id}
            {...attributes} // role="button", tabIndex=0, aria-roledescription, instructions
            {...listeners} // pointer, touch and keyboard drag handlers
            onClick={() => onOpen(card.id)}
            onKeyDown={(event) => {
                // Enter OPENS the card (but while dragging, Enter means "drop", so leave it alone).
                if (event.key === "Enter" && !isDragging) {
                    event.preventDefault();
                    onOpen(card.id);
                    return;
                }
                // Every other key (Space, arrows, Escape) goes to dnd-kit's keyboard handler.
                listeners?.onKeyDown?.(event);
            }}
        />
    );
}
