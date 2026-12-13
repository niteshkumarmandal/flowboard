import { screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { apiError, authResponse, json, mockFetch, renderWithProviders } from "@/test/utils";
import { ProtectedRoute } from "./RouteGuards";

function renderTree() {
    renderWithProviders(
        <Routes>
            <Route path="/login" element={<div>LOGIN PAGE</div>} />
            <Route element={<ProtectedRoute />}>
                <Route path="/secret" element={<div>SECRET PAGE</div>} />
            </Route>
        </Routes>,
        { route: "/secret" },
    );
}

describe("ProtectedRoute", () => {
    it("redirects to /login when the silent refresh finds no session", async () => {
        mockFetch({
            "POST /api/auth/refresh": () => json(401, apiError("UNAUTHORIZED", "No session")),
        });

        renderTree();

        expect(await screen.findByText("LOGIN PAGE")).toBeInTheDocument();
        expect(screen.queryByText("SECRET PAGE")).not.toBeInTheDocument();
    });

    it("shows the page when the silent refresh restores the session", async () => {
        mockFetch({
            "POST /api/auth/refresh": () => json(200, authResponse("token")),
        });

        renderTree();

        expect(await screen.findByText("SECRET PAGE")).toBeInTheDocument();
    });
});
