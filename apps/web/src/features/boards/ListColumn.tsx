import type { BoardListSummary, CardSummary, LabelSummary } from "@flowboard/shared";
import { useCreateCard } from "@/features/cards/hooks";
import { Button } from "@/ui/Button";
import { useToast } from "@/ui/Toast";
import { AddItemForm } from "./AddItemForm";
import { CardItem } from "./CardItem";
import { useDeleteList, useRenameList } from "./hooks";
import { InlineEditableText } from "./InlineEditableText";

interface ListColumnProps {
  boardId: string;
  list: BoardListSummary;
  cards: CardSummary[];
  labelsById: Map<string, LabelSummary>;
  canWrite: boolean;
  onOpenCard: (cardId: string) => void;
}

export function ListColumn({
  boardId,
  list,
  cards,
  labelsById,
  canWrite,
  onOpenCard,
}: ListColumnProps) {
  const toast = useToast();
  const renameList = useRenameList(boardId);
  const deleteList = useDeleteList(boardId);
  const createCard = useCreateCard(boardId);

  const handleDelete = () => {
    if (!window.confirm(`Delete "${list.title}" and all ${cards.length} of its cards?`)) return;
    deleteList.mutate(list.id, { onError: () => toast.error("Could not delete the list.") });
  };

  return (
    <section
      aria-label={list.title}
      className="flex max-h-full w-72 shrink-0 flex-col rounded-lg bg-slate-100 p-2"
    >
      <header className="mb-2 flex items-center justify-between gap-2 px-1">
        <InlineEditableText
          value={list.title}
          disabled={!canWrite}
          className="font-semibold"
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

      <div className="space-y-2 overflow-y-auto">
        {cards.map((card) => (
          <CardItem key={card.id} card={card} labelsById={labelsById} onOpen={onOpenCard} />
        ))}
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
