import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { useWorkspaces } from "@/features/workspaces/hooks";
import { isApiError } from "@/lib/http";
import { LAST_WORKSPACE_KEY, writeStorage } from "@/lib/storage";
import { Button } from "@/ui/Button";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState } from "@/ui/ErrorState";
import { Skeleton } from "@/ui/Skeleton";
import { useToast } from "@/ui/Toast";
import { AddItemForm } from "./AddItemForm";
import { useBoards, useCreateBoard } from "./hooks";

export function BoardsPage() {
    const { workspaceId = "" } = useParams<{ workspaceId: string }>();
    const toast = useToast();

    // Remember this workspace for next time (a harmless convenience).
    useEffect(() => {
        if (workspaceId) writeStorage(LAST_WORKSPACE_KEY, workspaceId);
    }, [workspaceId]);

    const boards = useBoards(workspaceId);
    const createBoard = useCreateBoard(workspaceId);
    const workspaces = useWorkspaces();

    // My role in THIS workspace, taken from the list we already have.
    const role = workspaces.data?.find((w) => w.id === workspaceId)?.role;
    const canCreate = role !== undefined && role !== "viewer";

    // ----- 1) loading -----
    if (boards.isPending) {
        return (
            <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 p-6 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }, (_, i) => (
                    <Skeleton key={i} className="h-24" />
                ))}
            </div>
        );
    }

    // ----- 2) error -----
    if (boards.isError) {
        const notFound = isApiError(boards.error) && boards.error.status === 404;
        return (
            <div className="mx-auto max-w-md p-6">
                <ErrorState
                    message={
                        notFound
                            ? "That workspace does not exist or you are not a member."
                            : "Could not load boards."
                    }
                    onRetry={notFound ? undefined : () => void boards.refetch()}
                />
                {notFound && (
                    <Link to="/" className="mt-4 block text-center text-indigo-600 hover:underline">
                        Go home
                    </Link>
                )}
            </div>
        );
    }

    const items = boards.data.pages.flatMap((page) => page.items);

    const createForm = canCreate ? (
        <AddItemForm
            label="New board"
            placeholder="Board title"
            maxLength={80}
            onAdd={(title) =>
                createBoard.mutateAsync({ title }).then(() => toast.success("Board created"))
            }
        />
    ) : undefined;

    // ----- 3) empty -----
    if (items.length === 0) {
        return (
            <div className="mx-auto max-w-2xl p-6">
                <EmptyState
                    title="No boards yet"
                    description="A board holds the lists and cards for one project."
                    action={createForm}
                />
            </div>
        );
    }

    // ----- 4) data -----
    return (
        <div className="mx-auto max-w-5xl space-y-4 p-6">
            <div className="flex items-center justify-between">
                <h1 className="text-xl font-semibold">Boards</h1>
                <div className="w-64">{createForm}</div>
            </div>

            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((board) => (
                    <li key={board.id}>
                        <Link
                            to={`/w/${workspaceId}/b/${board.id}`}
                            className="block rounded-lg border border-slate-200 bg-white p-4 shadow-sm hover:border-indigo-400"
                        >
                            <h2 className="font-medium">{board.title}</h2>
                            {board.description && (
                                <p className="mt-1 line-clamp-2 text-sm text-slate-600">
                                    {board.description}
                                </p>
                            )}
                        </Link>
                    </li>
                ))}
            </ul>

            {boards.hasNextPage && (
                <div className="text-center">
                    <Button
                        variant="secondary"
                        loading={boards.isFetchingNextPage}
                        onClick={() => void boards.fetchNextPage()}
                    >
                        Load more
                    </Button>
                </div>
            )}
        </div>
    );
}
