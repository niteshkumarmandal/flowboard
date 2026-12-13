import { Navigate, Outlet, useLocation, type Location } from "react-router-dom";
import { FullPageSpinner } from "@/ui/Spinner";
import { useAuth } from "./AuthProvider";

// The router "state" we attach when redirecting to /login.
interface FromState {
    from?: Location;
}

export function ProtectedRoute() {
    const { status } = useAuth();
    const location = useLocation();

    // We do not know yet: do NOT redirect, or logged-in users would flash the login page.
    if (status === "loading") return <FullPageSpinner />;

    if (status === "unauthenticated") {
        // Remember where they wanted to go, so we can send them back after login.
        return <Navigate to="/login" replace state={{ from: location } satisfies FromState} />;
    }

    return <Outlet />;
}

export function PublicOnlyRoute() {
    const { status } = useAuth();
    const location = useLocation();

    if (status === "loading") return <FullPageSpinner />;

    if (status === "authenticated") {
        // Logged in: go back to where they came from, or home.
        const from = (location.state as FromState | null)?.from;
        return <Navigate to={from ? `${from.pathname}${from.search}` : "/"} replace />;
    }

    return <Outlet />;
}
