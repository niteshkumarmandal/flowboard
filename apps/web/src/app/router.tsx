import { lazy } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { LoginPage } from "@/features/auth/LoginPage";
import { ProtectedRoute, PublicOnlyRoute } from "@/features/auth/RouteGuards";
import { SignupPage } from "@/features/auth/SignupPage";
import { VerifyEmailPage } from "@/features/auth/VerifyEmailPage";
import { AcceptInvitePage } from "@/features/workspaces/AcceptInvitePage";
import { AppLayout } from "./AppLayout";
import { HomePage } from "./HomePage";
import { NotFoundPage } from "./NotFoundPage";

// Loaded on demand (code splitting). "lazy" needs a default export, so we map it.
const BoardsPage = lazy(() =>
    import("@/features/boards/BoardsPage").then((m) => ({ default: m.BoardsPage })),
);
const BoardPage = lazy(() =>
    import("@/features/boards/BoardPage").then((m) => ({ default: m.BoardPage })),
);

export function AppRouter() {
    return (
        <BrowserRouter>
            <Routes>
                {/* Only for logged-OUT people */}
                <Route element={<PublicOnlyRoute />}>
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/signup" element={<SignupPage />} />
                </Route>

                {/* Open to everyone (the link comes from an email) */}
                <Route path="/verify-email" element={<VerifyEmailPage />} />

                {/* Only for logged-IN people, inside the app frame */}
                <Route element={<ProtectedRoute />}>
                    <Route element={<AppLayout />}>
                        <Route index element={<HomePage />} />
                        <Route path="/invites/accept" element={<AcceptInvitePage />} />
                        <Route path="/w/:workspaceId" element={<BoardsPage />} />
                        <Route path="/w/:workspaceId/b/:boardId" element={<BoardPage />} />
                    </Route>
                </Route>

                <Route path="*" element={<NotFoundPage />} />
            </Routes>
        </BrowserRouter>
    );
}
