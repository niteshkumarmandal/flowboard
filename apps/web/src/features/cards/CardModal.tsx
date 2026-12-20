import type { BoardDetail, CardSummary } from "@flowboard/shared";
import { useEffect, useState } from "react";
import { useMembers } from "@/features/workspaces/hooks";
import { Button } from "@/ui/Button";
import { Modal } from "@/ui/Modal";
import { useToast } from "@/ui/Toast";
import { CardAssignees } from "./CardAssignees";
import { CardDetailsForm } from "./CardDetailsForm";
import { CardLabels } from "./CardLabels";
import { useDeleteCard } from "./hooks";
import { CommentsSection } from "@/features/comments/CommentsSection";

interface CardModalProps {
    card: CardSummary; // the LIVE card from the cache (it may change under us)
    board: BoardDetail;
    workspaceId: string;
    canWrite: boolean;
    onClose: () => void;
}

export function CardModal({ card, board, workspaceId, canWrite, onClose }: CardModalProps) {
    const boardId = board.board.id;
    const toast = useToast();
    const members = useMembers(workspaceId);
    const deleteCard = useDeleteCard(boardId);

    // The version the form was built from, and whether the user has started editing.
    const [base, setBase] = useState(card);
    const [dirty, setDirty] = useState(false);

    // Someone else (or our own save) produced a newer version.
    const stale = card.version !== base.version;

    // Not editing: silently adopt it. Editing: leave their text alone (the banner below shows).
    useEffect(() => {
        if (stale && !dirty) setBase(card);
    }, [stale, dirty, card]);

    const handleDelete = () => {
        if (!window.confirm("Delete this card? This cannot be undone.")) return;
        deleteCard.mutate(card.id, {
            onSuccess: () => {
                toast.success("Card deleted");
                onClose();
            },
            onError: () => toast.error("Could not delete the card."),
        });
    };

    return (
        <Modal open onClose={onClose} title="Card details" size="lg">
            <div className="space-y-6">
                {stale && dirty && (
                    <div
                        role="status"
                        className="flex flex-wrap items-center gap-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900"
                    >
                        <span>Someone changed this card while you were editing.</span>
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                                setBase(card); // adopt the latest...
                                setDirty(false); // ...and drop my unsaved edits
                            }}
                        >
                            Load latest (discard my edits)
                        </Button>
                    </div>
                )}

                {/* The key remounts the form ONLY when we deliberately adopt a new base version. */}
                <CardDetailsForm
                    key={`${base.id}:${base.version}`}
                    card={base}
                    boardId={boardId}
                    canWrite={canWrite}
                    onDirtyChange={setDirty}
                />

                <CardLabels
                    card={card}
                    labels={board.labels}
                    boardId={boardId}
                    canWrite={canWrite}
                />

                <CardAssignees
                    card={card}
                    members={members.data ?? []}
                    isLoading={members.isPending}
                    boardId={boardId}
                    canWrite={canWrite}
                />

                <CommentsSection
                    cardId={card.id}
                    workspaceId={workspaceId}
                    role={board.role}
                    canWrite={canWrite}
                />

                {canWrite && (
                    <div className="border-t border-slate-200 pt-4">
                        <Button
                            variant="danger"
                            size="sm"
                            loading={deleteCard.isPending}
                            onClick={handleDelete}
                        >
                            Delete card
                        </Button>
                    </div>
                )}
            </div>
        </Modal>
    );
}
