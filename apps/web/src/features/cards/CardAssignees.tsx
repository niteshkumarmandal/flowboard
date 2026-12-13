import type { CardSummary, Member } from "@flowboard/shared";
import { Skeleton } from "@/ui/Skeleton";
import { useToast } from "@/ui/Toast";
import { useSetCardAssignees } from "./hooks";

export function CardAssignees({
    card,
    members,
    isLoading,
    boardId,
    canWrite,
}: {
    card: CardSummary;
    members: Member[];
    isLoading: boolean;
    boardId: string;
    canWrite: boolean;
}) {
    const toast = useToast();
    const setAssignees = useSetCardAssignees(boardId);

    const toggle = (userId: string) => {
        const next = card.assigneeIds.includes(userId)
            ? card.assigneeIds.filter((id) => id !== userId)
            : [...card.assigneeIds, userId];
        setAssignees.mutate(
            { cardId: card.id, userIds: next },
            { onError: () => toast.error("Could not update assignees.") },
        );
    };

    return (
        <section aria-label="Assignees" className="space-y-2">
            <h3 className="text-sm font-medium text-slate-700">Assignees</h3>

            {isLoading && <Skeleton className="h-8 w-full" />}

            <ul className="space-y-1">
                {members.map((member) => (
                    <li key={member.userId}>
                        <label className="flex items-center gap-2 text-sm">
                            <input
                                type="checkbox"
                                checked={card.assigneeIds.includes(member.userId)}
                                disabled={!canWrite || setAssignees.isPending}
                                onChange={() => toggle(member.userId)}
                            />
                            <span>{member.name}</span>
                            <span className="text-slate-500">({member.email})</span>
                        </label>
                    </li>
                ))}
            </ul>
        </section>
    );
}
