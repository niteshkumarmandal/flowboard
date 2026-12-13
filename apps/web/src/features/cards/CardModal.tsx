import type { BoardDetail, CardSummary } from "@flowboard/shared";
import { useMembers } from "@/features/workspaces/hooks";
import { Button } from "@/ui/Button";
import { Modal } from "@/ui/Modal";
import { useToast } from "@/ui/Toast";
import { CardAssignees } from "./CardAssignees";
import { CardDetailsForm } from "./CardDetailsForm";
import { CardLabels } from "./CardLabels";
import { useDeleteCard } from "./hooks";

interface CardModalProps {
    card: CardSummary;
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
                {/* key = id + version: a new version REMOUNTS the form with fresh values */}
                <CardDetailsForm
                    key={`${card.id}:${card.version}`}
                    card={card}
                    boardId={boardId}
                    canWrite={canWrite}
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
