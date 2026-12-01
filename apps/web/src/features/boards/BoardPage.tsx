import { useEffect, useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type { LabelSummary } from "@flowboard/shared";
import { CardModal } from "@/features/cards/CardModal";
import { isApiError } from "@/lib/http";
import { ErrorState } from "@/ui/ErrorState";
import { Skeleton } from "@/ui/Skeleton";
import { AddItemForm } from "./AddItemForm";
import { useBoard, useCreateList } from "./hooks";
import { ListColumn } from "./ListColumn";
import { groupCardsByList } from "./selectors";

export function BoardPage() {
  const { workspaceId = "", boardId = "" } = useParams<{ workspaceId: string; boardId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const openCardId = searchParams.get("card"); // URL state: which card is open

  const boardQuery = useBoard(boardId);
  const createList = useCreateList(boardId);
  const data = boardQuery.data;

  // Derived data, recomputed ONLY when the board data changes.
  const cardsByList = useMemo(() => groupCardsByList(data?.cards ?? []), [data?.cards]);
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

  // ----- 4) data (a board with zero lists is still shown: it has the "Add a list" form) -----
  const { board, lists, role } = boardQuery.data;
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
          <span className="rounded bg-slate-200 px-2 py-0.5 text-xs text-slate-700">View only</span>
        )}
      </div>

      {/* Horizontal scroll area: the columns */}
      <div className="flex flex-1 items-start gap-4 overflow-x-auto px-6 pb-6">
        {lists.map((list) => (
          <ListColumn
            key={list.id}
            boardId={boardId}
            list={list}
            cards={cardsByList.get(list.id) ?? []}
            labelsById={labelsById}
            canWrite={canWrite}
            onOpenCard={openCardById}
          />
        ))}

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

      {openCard && (
        <CardModal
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
