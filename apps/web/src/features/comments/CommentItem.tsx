import type { CommentSummary } from "@flowboard/shared";
import { useState } from "react";
import { timeAgo } from "@/lib/dates";
import { Button } from "@/ui/Button";
import { useToast } from "@/ui/Toast";
import { useDeleteComment, useUpdateComment } from "./hooks";
import { CommentComposer } from "./CommentComposer";
import { MarkdownView } from "./MarkdownView";
import type { Member } from "@flowboard/shared";

interface CommentItemProps {
    comment: CommentSummary;
    cardId: string;
    members: Member[];
    nameById: Map<string, string>;
    currentUserId: string | undefined;
    currentRole: "owner" | "member" | "viewer";
    canWrite: boolean;
}

export function CommentItem({
    comment,
    cardId,
    members,
    nameById,
    currentUserId,
    currentRole,
    canWrite,
}: CommentItemProps) {
    const toast = useToast();
    const [editing, setEditing] = useState(false);
    const updateComment = useUpdateComment(cardId);
    const deleteComment = useDeleteComment(cardId);

    const isAuthor = comment.authorId !== null && comment.authorId === currentUserId;
    const canEdit = isAuthor && canWrite;
    const canDelete = (isAuthor || currentRole === "owner") && canWrite;
    const authorName = comment.authorId
        ? (nameById.get(comment.authorId) ?? "Someone")
        : "Deleted user";

    const handleDelete = () => {
        if (!window.confirm("Delete this comment?")) return;
        deleteComment.mutate(comment.id, {
            onError: () => toast.error("Could not delete the comment."),
        });
    };

    return (
        <li className="space-y-1 rounded-md border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-medium text-slate-700">{authorName}</span>
                <time
                    dateTime={comment.createdAt}
                    title={new Date(comment.createdAt).toLocaleString()}
                >
                    {timeAgo(comment.createdAt)}
                </time>
                {comment.editedAt && <span>(edited)</span>}
            </div>

            {editing ? (
                <CommentComposer
                    members={members}
                    initialValue={comment.body}
                    submitLabel="Save"
                    onSubmit={async (body) => {
                        await updateComment.mutateAsync({ commentId: comment.id, body });
                        setEditing(false);
                    }}
                    onCancel={() => setEditing(false)}
                />
            ) : (
                <MarkdownView markdown={comment.body} nameById={nameById} />
            )}

            {!editing && (canEdit || canDelete) && (
                <div className="flex gap-1">
                    {canEdit && (
                        <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                            Edit
                        </Button>
                    )}
                    {canDelete && (
                        <Button size="sm" variant="ghost" onClick={handleDelete}>
                            Delete
                        </Button>
                    )}
                </div>
            )}
        </li>
    );
}
