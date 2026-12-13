import { useNavigate, Navigate } from "react-router-dom";
import { CreateWorkspaceForm } from "@/features/workspaces/CreateWorkspaceForm";
import { useWorkspaces } from "@/features/workspaces/hooks";
import { LAST_WORKSPACE_KEY, readStorage } from "@/lib/storage";
import { ErrorState } from "@/ui/ErrorState";
import { Skeleton } from "@/ui/Skeleton";

export function HomePage() {
    const navigate = useNavigate();
    const workspaces = useWorkspaces();

    if (workspaces.isPending) {
        return (
            <div className="mx-auto max-w-md space-y-3 p-6">
                <Skeleton className="h-8 w-2/3" />
                <Skeleton className="h-24 w-full" />
            </div>
        );
    }

    if (workspaces.isError) {
        return (
            <div className="mx-auto max-w-md p-6">
                <ErrorState
                    message="Could not load your workspaces."
                    onRetry={() => void workspaces.refetch()}
                />
            </div>
        );
    }

    const lastId = readStorage(LAST_WORKSPACE_KEY);
    const target = workspaces.data.find((w) => w.id === lastId) ?? workspaces.data[0];

    // No workspace yet: onboarding.
    if (!target) {
        return (
            <div className="mx-auto mt-16 max-w-md px-4">
                <h1 className="text-2xl font-semibold">Welcome to Flowboard</h1>
                <p className="mb-6 mt-1 text-slate-600">
                    A workspace is where your team's boards live. Create your first one.
                </p>
                <CreateWorkspaceForm onCreated={(workspace) => navigate(`/w/${workspace.id}`)} />
            </div>
        );
    }

    return <Navigate to={`/w/${target.id}`} replace />;
}
