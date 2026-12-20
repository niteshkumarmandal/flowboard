import { useMemo } from "react";
import { useMe } from "@/features/auth/AuthProvider";
import { useMembers } from "@/features/workspaces/hooks";
import { Button } from "@/ui/Button";
import { ErrorState } from "@/ui/ErrorState";
import { Skeleton } from "@/ui/Skeleton";
import { CommentComposer } from "./CommentComposer";
import { CommentItem } from "./CommentItem";
import { useComments, useCreateComment } from "./hooks";

interface CommentsSectionProps {
    cardId: string;
    workspaceId: string;
    role: "owner" | "member" | "viewer";
    canWrite: boolean;
}

export function CommentsSection({ cardId, workspaceId, role, canWrite }: CommentsSectionProps) {
    const me = useMe();
    const members = useMembers(workspaceId);
    const comments = useComments(cardId);
    const createComment = useCreateComment(cardId);

    // One lookup table: user id -> current name (for author names AND mention chips).
    const nameById = useMemo(
        () => new Map((members.data ?? []).map((member) => [member.userId, member.name])),
        [members.data],
    );

    // Pages come newest-first. Show OLDEST first, newest at the bottom (like every chat).
    const ordered = useMemo(
        () =>
            comments.data ? [...comments.data.pages.flatMap((page) => page.items)].reverse() : [],
        [comments.data],
    );

    return (
        <section aria-label="Comments" className="space-y-3">
            <h3 className="text-sm font-medium text-slate-700">Comments</h3>

            {comments.isPending && <Skeleton className="h-16 w-full" />}

            {comments.isError && (
                <ErrorState
                    message="Could not load comments."
                    onRetry={() => void comments.refetch()}
                />
            )}

            {comments.isSuccess && (
                <>
                    {comments.hasNextPage && (
                        <Button
                            size="sm"
                            variant="secondary"
                            loading={comments.isFetchingNextPage}
                            onClick={() => void comments.fetchNextPage()}
                        >
                            Load older comments
                        </Button>
                    )}

                    {ordered.length === 0 && (
                        <p className="text-sm text-slate-500">No comments yet.</p>
                    )}

                    <ul className="space-y-2">
                        {ordered.map((comment) => (
                            <CommentItem
                                key={comment.id}
                                comment={comment}
                                cardId={cardId}
                                members={members.data ?? []}
                                nameById={nameById}
                                currentUserId={me.data?.id}
                                currentRole={role}
                                canWrite={canWrite}
                            />
                        ))}
                    </ul>
                </>
            )}

            {canWrite ? (
                <CommentComposer
                    members={members.data ?? []}
                    onSubmit={(body) => createComment.mutateAsync(body)}
                />
            ) : (
                <p className="text-sm text-slate-500">You can read comments, but not write them.</p>
            )}
        </section>
    );
}
