import { Suspense } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth, useMe } from "@/features/auth/AuthProvider";
import { VerifyEmailBanner } from "@/features/auth/VerifyEmailBanner";
import { WorkspaceSwitcher } from "@/features/workspaces/WorkspaceSwitcher";
import { Button } from "@/ui/Button";
import { ErrorState } from "@/ui/ErrorState";
import { Skeleton } from "@/ui/Skeleton";
import { NotificationBell } from "@/features/notifications/NotificationBell";
import { useNotificationRealtime } from "@/features/notifications/useNotificationRealtime";

function PageSkeleton() {
    return (
        <div className="mx-auto max-w-5xl space-y-4 p-6">
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-32 w-full" />
        </div>
    );
}

export function AppLayout() {
    const { logout } = useAuth();
    const me = useMe();
    const location = useLocation();
    useNotificationRealtime();

    return (
        <div className="flex min-h-screen flex-col">
            <header className="flex items-center gap-4 border-b border-slate-200 bg-white px-4 py-2">
                <Link to="/" className="font-semibold text-indigo-600">
                    Flowboard
                </Link>
                <WorkspaceSwitcher />
                <div className="ml-auto flex items-center gap-3">
                    <NotificationBell />
                    <span className="hidden text-sm text-slate-600 sm:inline">
                        {me.data?.email}
                    </span>
                    <Button variant="secondary" size="sm" onClick={() => void logout()}>
                        Sign out
                    </Button>
                </div>
            </header>

            <VerifyEmailBanner />

            <main className="flex-1">
                <ErrorBoundary
                    resetKeys={[location.pathname]} // navigating away clears a crash
                    fallbackRender={({ resetErrorBoundary }) => (
                        <div className="mx-auto max-w-md p-6">
                            <ErrorState
                                message="Something broke while showing this page."
                                onRetry={resetErrorBoundary}
                            />
                        </div>
                    )}
                >
                    <Suspense fallback={<PageSkeleton />}>
                        <Outlet />
                    </Suspense>
                </ErrorBoundary>
            </main>
        </div>
    );
}
