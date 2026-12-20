import { useMemo } from "react";
import { useMembers } from "@/features/workspaces/hooks";
import { timeAgo } from "@/lib/dates";
import { Button } from "@/ui/Button";
import { ErrorState } from "@/ui/ErrorState";
import { Modal } from "@/ui/Modal";
import { Skeleton } from "@/ui/Skeleton";
import { describeActivity } from "./describeActivity";
import { useActivity } from "./hooks";

interface ActivityPanelProps {
    boardId: string;
    workspaceId: string;
    open: boolean;
    onClose: () => void;
}

export function ActivityPanel({ boardId, workspaceId, open, onClose }: ActivityPanelProps) {
    const members = useMembers(workspaceId);
    const activity = useActivity(boardId, open);

    const nameById = useMemo(
        () => new Map((members.data ?? []).map((member) => [member.userId, member.name])),
        [members.data],
    );
    const nameOf = (userId: string | null): string =>
        userId ? (nameById.get(userId) ?? "Someone") : "Someone";

    const entries = activity.data?.pages.flatMap((page) => page.items) ?? [];

    return (
        <Modal open={open} onClose={onClose} title="Activity" size="lg">
            {activity.isPending && <Skeleton className="h-24 w-full" />}
            {activity.isError && (
                <ErrorState
                    message="Could not load activity."
                    onRetry={() => void activity.refetch()}
                />
            )}

            {activity.isSuccess && entries.length === 0 && (
                <p className="text-sm text-slate-500">Nothing has happened yet.</p>
            )}

            <ul className="space-y-2">
                {entries.map((entry) => (
                    <li key={entry.id} className="flex justify-between gap-4 text-sm">
                        <span>{describeActivity(entry, nameOf)}</span>
                        <time
                            dateTime={entry.createdAt}
                            className="shrink-0 text-xs text-slate-500"
                        >
                            {timeAgo(entry.createdAt)}
                        </time>
                    </li>
                ))}
            </ul>

            {activity.hasNextPage && (
                <div className="mt-4 text-center">
                    <Button
                        variant="secondary"
                        size="sm"
                        loading={activity.isFetchingNextPage}
                        onClick={() => void activity.fetchNextPage()}
                    >
                        Load more
                    </Button>
                </div>
            )}
        </Modal>
    );
}
