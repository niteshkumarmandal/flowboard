import type { CardSummary, LabelSummary } from "@flowboard/shared";
import { cn } from "@/lib/cn";
import { formatDueDate, isOverdue } from "@/lib/dates";

export function CardItem({
  card,
  labelsById,
  onOpen,
}: {
  card: CardSummary;
  labelsById: Map<string, LabelSummary>;
  onOpen: (cardId: string) => void;
}) {
  // Resolve ids to label objects. filter(...) drops ids whose label vanished.
  const labels = card.labelIds
    .map((id) => labelsById.get(id))
    .filter((label): label is LabelSummary => label !== undefined);

  return (
    <button
      type="button"
      onClick={() => onOpen(card.id)}
      className="block w-full rounded-md border border-slate-200 bg-white p-2 text-left text-sm shadow-sm hover:border-indigo-400 focus-visible:ring-2 focus-visible:ring-indigo-500"
    >
      {labels.length > 0 && (
        <div className="mb-1 flex flex-wrap gap-1">
          {labels.map((label) => (
            <span
              key={label.id}
              title={label.name}
              className="h-2 w-8 rounded-full"
              style={{ backgroundColor: label.color }} // dynamic colour: must be inline
            />
          ))}
        </div>
      )}

      <div>{card.title}</div>

      {(card.dueAt || card.assigneeIds.length > 0) && (
        <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
          {card.dueAt && (
            <span
              className={cn(
                "rounded px-1.5 py-0.5",
                isOverdue(card.dueAt) ? "bg-red-100 text-red-700" : "bg-slate-100",
              )}
            >
              {formatDueDate(card.dueAt)}
            </span>
          )}
          {card.assigneeIds.length > 0 && <span>{card.assigneeIds.length} assigned</span>}
        </div>
      )}
    </button>
  );
}
