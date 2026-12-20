import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { LabelSummary } from "@flowboard/shared";
import { CardModal } from "@/features/cards/CardModal";
import { isApiError } from "@/lib/http";
import { ErrorState } from "@/ui/ErrorState";
import { Skeleton } from "@/ui/Skeleton";
import { BoardCanvas } from "./dnd/BoardCanvas";
import { useBoard } from "./hooks";
import { ConnectionBadge } from "@/features/realtime/ConnectionBadge";
import { PresenceBar } from "@/features/realtime/PresenceBar";
import { useBoardRealtime } from "@/features/realtime/useBoardRealtime";
import { ActivityPanel } from "@/features/activity/ActivityPanel";
import { Button } from "@/ui/Button";

export function BoardPage() {
    const { workspaceId = "", boardId = "" } = useParams<{
        workspaceId: string;
        boardId: string;
    }>();
    const [searchParams, setSearchParams] = useSearchParams();
    const openCardId = searchParams.get("card"); // URL state: which card is open

    const [activityOpen, setActivityOpen] = useState(false);

    const boardQuery = useBoard(boardId);
    const data = boardQuery.data;
    // Keep this board live: remote changes patch the cache, presence is reported.
    const { presence } = useBoardRealtime(boardId);

    const labelsById = useMemo(
        () => new Map<string, LabelSummary>((data?.labels ?? []).map((label) => [label.id, label])),
        [data?.labels],
    );

    const openCard = openCardId ? data?.cards.find((card) => card.id === openCardId) : undefined;

    // If the URL names a card that does not exist (anymore), clean the URL.
    useEffect(() => {
        if (data && openCardId && !openCard) {
            setSearchParams(
                (params) => {
                    params.delete("card");
                    return params;
                },
                { replace: true },
            );
        }
    }, [data, openCardId, openCard, setSearchParams]);

    const openCardById = (cardId: string) => setSearchParams({ card: cardId });
    const closeCard = () =>
        setSearchParams(
            (params) => {
                params.delete("card");
                return params;
            },
            { replace: true },
        );

    // ----- 1) loading -----
    if (boardQuery.isPending) {
        return (
            <div className="flex gap-4 overflow-x-auto p-6">
                {Array.from({ length: 3 }, (_, i) => (
                    <Skeleton key={i} className="h-64 w-72 shrink-0" />
                ))}
            </div>
        );
    }

    // ----- 2) error -----
    if (boardQuery.isError) {
        const notFound = isApiError(boardQuery.error) && boardQuery.error.status === 404;
        return (
            <div className="mx-auto max-w-md p-6">
                <ErrorState
                    message={
                        notFound
                            ? "This board does not exist or you do not have access."
                            : "Could not load the board."
                    }
                    onRetry={notFound ? undefined : () => void boardQuery.refetch()}
                />
            </div>
        );
    }

    // ----- 4) data -----
    const { board, role } = boardQuery.data;
    const canWrite = role !== "viewer" && !board.archived;

    return (
        <div className="flex h-[calc(100vh-3.25rem)] flex-col">
            <div className="flex items-center gap-3 px-6 py-3">
                <Link to={`/w/${workspaceId}`} className="text-sm text-indigo-600 hover:underline">
                    ← Boards
                </Link>
                <h1 className="text-xl font-semibold">{board.title}</h1>
                {board.archived && (
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                        Archived (read-only)
                    </span>
                )}
                {role === "viewer" && (
                    <span className="rounded bg-slate-200 px-2 py-0.5 text-xs text-slate-700">
                        View only
                    </span>
                )}
                <div className="ml-auto flex items-center gap-3">
                    <Button size="sm" variant="secondary" onClick={() => setActivityOpen(true)}>
                        Activity
                    </Button>
                    <PresenceBar userIds={presence} workspaceId={workspaceId} />
                    <ConnectionBadge />
                </div>
            </div>

            <BoardCanvas
                board={boardQuery.data}
                canWrite={canWrite}
                labelsById={labelsById}
                onOpenCard={openCardById}
            />

            <ActivityPanel
                boardId={boardId}
                workspaceId={workspaceId}
                open={activityOpen}
                onClose={() => setActivityOpen(false)}
            />

            {openCard && (
                <CardModal
                    key={openCard.id}
                    card={openCard}
                    board={boardQuery.data}
                    workspaceId={workspaceId}
                    canWrite={canWrite}
                    onClose={closeCard}
                />
            )}
        </div>
    );
}
