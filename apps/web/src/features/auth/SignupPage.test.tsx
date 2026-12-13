import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { apiError, json, mockFetch, renderWithProviders } from "@/test/utils";
import { SignupPage } from "./SignupPage";

// The AuthProvider tries a silent refresh on startup; for these tests there is no session.
const noSession = () => json(401, apiError("UNAUTHORIZED", "No session"));

async function fillForm(password: string) {
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^name/i), "Alex");
    await user.type(screen.getByLabelText(/email/i), "alex@example.com");
    await user.type(screen.getByLabelText(/password/i), password);
    await user.click(screen.getByRole("button", { name: /create account/i }));
}

describe("SignupPage", () => {
    it("blocks a short password on the client, without calling the server", async () => {
        const fetchMock = mockFetch({ "POST /api/auth/refresh": noSession });
        renderWithProviders(<SignupPage />);

        await fillForm("short");

        expect(await screen.findByText(/at least 10 characters/i)).toBeInTheDocument();
        const signupCalls = fetchMock.mock.calls.filter(([url]) =>
            String(url).includes("/auth/signup"),
        );
        expect(signupCalls).toHaveLength(0);
    });

    it("shows the server's EMAIL_TAKEN error on the email field", async () => {
        mockFetch({
            "POST /api/auth/refresh": noSession,
            "POST /api/auth/signup": () =>
                json(409, apiError("EMAIL_TAKEN", "An account with this email already exists")),
        });
        renderWithProviders(<SignupPage />);

        await fillForm("correct-horse-battery");

        expect(await screen.findByText(/already has an account/i)).toBeInTheDocument();
    });
});
