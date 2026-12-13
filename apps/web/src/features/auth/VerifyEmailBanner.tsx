import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/ui/Button";
import { useToast } from "@/ui/Toast";
import { authApi } from "./api";
import { useMe } from "./AuthProvider";

export function VerifyEmailBanner() {
    const me = useMe();
    const queryClient = useQueryClient();
    const toast = useToast();

    const resend = useMutation({
        mutationFn: () => authApi.resendVerification(),
        onSuccess: () => toast.success("Verification email sent. Check your inbox."),
        onError: () => toast.error("Could not send the email. Please try again later."),
    });

    // Nothing to show while loading, on error, or when already verified.
    if (!me.data || me.data.emailVerified) return null;

    return (
        <div className="flex flex-wrap items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
            <span>
                Please verify your email address to create workspaces and accept invitations.
            </span>
            <Button
                size="sm"
                variant="secondary"
                loading={resend.isPending}
                onClick={() => resend.mutate()}
            >
                Resend email
            </Button>
            <Button
                size="sm"
                variant="ghost"
                onClick={() => void queryClient.invalidateQueries({ queryKey: queryKeys.me })}
            >
                I have verified it
            </Button>
        </div>
    );
}
