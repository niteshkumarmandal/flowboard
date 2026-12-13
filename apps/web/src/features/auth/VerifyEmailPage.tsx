import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { isApiError } from "@/lib/http";
import { queryKeys } from "@/lib/queryKeys";
import { Spinner } from "@/ui/Spinner";
import { authApi } from "./api";

export function VerifyEmailPage() {
    const [searchParams] = useSearchParams();
    const token = searchParams.get("token");
    const queryClient = useQueryClient();

    const verify = useMutation({
        mutationFn: (value: string) => authApi.verifyEmail(value),
        // The user's "emailVerified" flag just changed on the server: refresh it.
        onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.me }),
    });

    // The token is SINGLE-USE. A ref makes sure we send it exactly once,
    // even though React StrictMode runs effects twice in development.
    const started = useRef(false);
    useEffect(() => {
        if (!token || started.current) return;
        started.current = true;
        verify.mutate(token);
    }, [token, verify]);

    return (
        <div className="mx-auto mt-16 w-full max-w-sm px-4 text-center">
            <h1 className="mb-4 text-2xl font-semibold">Email verification</h1>

            {!token && <p className="text-red-600">This link is missing its token.</p>}

            {token && verify.isPending && (
                <p className="flex items-center justify-center gap-2 text-slate-600">
                    <Spinner /> Verifying...
                </p>
            )}

            {verify.isSuccess && (
                <>
                    <p className="text-emerald-700">Your email is verified. Thank you!</p>
                    <Link to="/" className="mt-4 inline-block text-indigo-600 hover:underline">
                        Continue to Flowboard
                    </Link>
                </>
            )}

            {verify.isError && (
                <p className="text-red-600">
                    {isApiError(verify.error) ? verify.error.message : "Something went wrong."}
                </p>
            )}
        </div>
    );
}
