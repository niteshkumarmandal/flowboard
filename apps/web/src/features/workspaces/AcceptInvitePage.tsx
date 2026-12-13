import { useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { isApiError } from "@/lib/http";
import { Spinner } from "@/ui/Spinner";
import { useAcceptInvite } from "./hooks";

export function AcceptInvitePage() {
    const [searchParams] = useSearchParams();
    const token = searchParams.get("token");
    const navigate = useNavigate();
    const accept = useAcceptInvite();

    // Single-use token: send it exactly once (see the StrictMode note in VerifyEmailPage).
    const started = useRef(false);
    useEffect(() => {
        if (!token || started.current) return;
        started.current = true;
        accept.mutate(token, {
            onSuccess: (workspace) => navigate(`/w/${workspace.id}`, { replace: true }),
        });
    }, [token, accept, navigate]);

    return (
        <div className="mx-auto mt-16 max-w-sm px-4 text-center">
            <h1 className="mb-4 text-2xl font-semibold">Joining workspace</h1>

            {!token && <p className="text-red-600">This invitation link is missing its token.</p>}

            {accept.isPending && (
                <p className="flex items-center justify-center gap-2 text-slate-600">
                    <Spinner /> Accepting invitation...
                </p>
            )}

            {accept.isError && (
                <>
                    <p className="text-red-600">
                        {isApiError(accept.error) ? accept.error.message : "Something went wrong."}
                    </p>
                    <Link to="/" className="mt-4 inline-block text-indigo-600 hover:underline">
                        Go home
                    </Link>
                </>
            )}
        </div>
    );
}
