import type { CardSummary, LabelSummary } from "@flowboard/shared";
import type { ComponentPropsWithRef } from "react";
import { cn } from "@/lib/cn";
import { formatDueDate, isOverdue } from "@/lib/dates";

type CardItemProps = ComponentPropsWithRef<"div"> & {
    card: CardSummary;
    labelsById: Map<string, LabelSummary>;
    dragging?: boolean; // this is the ORIGINAL card while its copy is being dragged
    pending?: boolean; // a move is saved optimistically, the server has not confirmed yet
    overlay?: boolean; // this is the floating copy under the pointer
};

export function CardItem({
    card,
    labelsById,
    dragging,
    pending,
    overlay,
    className,
    ...rest
}: CardItemProps) {
    // Resolve label ids to label objects (skip ids whose label vanished).
    const labels = card.labelIds
        .map((id) => labelsById.get(id))
        .filter((label): label is LabelSummary => label !== undefined);

    return (
        <div
            className={cn(
                "block w-full touch-manipulation rounded-md border border-slate-200 bg-white p-2 text-left text-sm shadow-sm",
                "cursor-grab hover:border-indigo-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
                dragging && "opacity-40",
                pending && "opacity-70",
                overlay && "rotate-2 cursor-grabbing shadow-xl",
                className,
            )}
            {...rest}
        >
            {labels.length > 0 && (
                <div className="mb-1 flex flex-wrap gap-1">
                    {labels.map((label) => (
                        <span
                            key={label.id}
                            title={label.name}
                            className="h-2 w-8 rounded-full"
                            style={{ backgroundColor: label.color }}
                        />
                    ))}
                </div>
            )}

            <div>{card.title}</div>

            {(card.dueAt || card.assigneeIds.length > 0 || pending) && (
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
                    {pending && <span className="italic text-slate-400">Saving...</span>}
                </div>
            )}
        </div>
    );
}
