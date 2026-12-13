import { Router } from "express";
import {
    ForgotPasswordSchema,
    LoginSchema,
    ResetPasswordSchema,
    SignupSchema,
    VerifyEmailSchema,
    type ApiError,
    type AuthResponse,
} from "@flowboard/shared";
import { REFRESH_COOKIE_NAME } from "../../config/constants";
import { parseOrThrow } from "../../lib/validate";
import { authenticate, getAuth } from "../../middleware/authenticate";
import { authLimiter, emailLimiter } from "../../middleware/rate-limit";
import { requireClientHeader } from "../../middleware/require-client-header";
import { clearRefreshCookie, setRefreshCookie } from "./auth.cookies";
import * as authService from "./auth.service";

export const authRouter = Router();

// Read the refresh token out of the cookie (or undefined if missing/not text).
function readRefreshCookie(cookies: unknown): string | undefined {
    if (typeof cookies !== "object" || cookies === null) return undefined;
    const value = (cookies as Record<string, unknown>)[REFRESH_COOKIE_NAME];
    return typeof value === "string" && value.length > 0 ? value : undefined;
}

// ---------------- POST /auth/signup ----------------
authRouter.post("/signup", authLimiter, async (req, res) => {
    const input = parseOrThrow(SignupSchema, req.body); // 400 if invalid
    const { user, accessToken, refreshToken } = await authService.signup(input);

    setRefreshCookie(res, refreshToken); // refresh token goes in the cookie...
    const body: AuthResponse = { accessToken, user }; // ...access token goes in the JSON
    res.status(201).json(body);
});

// ---------------- POST /auth/login ----------------
authRouter.post("/login", authLimiter, async (req, res) => {
    const input = parseOrThrow(LoginSchema, req.body);
    const { user, accessToken, refreshToken } = await authService.login(input);

    setRefreshCookie(res, refreshToken);
    const body: AuthResponse = { accessToken, user };
    res.status(200).json(body);
});

// ---------------- POST /auth/refresh ----------------
// requireClientHeader = CSRF defence, because this endpoint is authenticated by a COOKIE.
authRouter.post("/refresh", requireClientHeader, async (req, res) => {
    const rawToken = readRefreshCookie(req.cookies);
    if (!rawToken) {
        const body: ApiError = { error: { code: "UNAUTHORIZED", message: "No session" } };
        res.status(401).json(body);
        return;
    }

    try {
        const { user, accessToken, refreshToken } = await authService.refreshSession(rawToken);
        setRefreshCookie(res, refreshToken); // the NEW rotated token replaces the old cookie
        const body: AuthResponse = { accessToken, user };
        res.status(200).json(body);
    } catch (err) {
        // If the session is dead, also delete the useless cookie from the browser.
        clearRefreshCookie(res);
        throw err; // the error handler turns it into the 401 response
    }
});

// ---------------- POST /auth/logout ----------------
authRouter.post("/logout", requireClientHeader, async (req, res) => {
    await authService.logout(readRefreshCookie(req.cookies));
    clearRefreshCookie(res);
    res.status(204).end();
});

// ---------------- GET /auth/me ----------------
authRouter.get("/me", authenticate, async (req, res) => {
    const user = await authService.getMe(getAuth(req).userId);
    res.status(200).json({ user });
});

// ---------------- POST /auth/verify-email ----------------
authRouter.post("/verify-email", async (req, res) => {
    const { token } = parseOrThrow(VerifyEmailSchema, req.body);
    await authService.verifyEmail(token);
    res.status(204).end();
});

// ---------------- POST /auth/resend-verification ----------------
authRouter.post("/resend-verification", authenticate, emailLimiter, async (req, res) => {
    await authService.resendVerification(getAuth(req).userId);
    res.status(202).json({ message: "If your email is not verified yet, a new link was sent" });
});

// ---------------- POST /auth/password/forgot ----------------
authRouter.post("/password/forgot", emailLimiter, async (req, res) => {
    const { email } = parseOrThrow(ForgotPasswordSchema, req.body);
    await authService.requestPasswordReset(email);
    // ALWAYS the same answer, so this endpoint cannot be used to discover accounts.
    res.status(202).json({ message: "If that email has an account, a reset link was sent" });
});

// ---------------- POST /auth/password/reset ----------------
authRouter.post("/password/reset", authLimiter, async (req, res) => {
    const { token, password } = parseOrThrow(ResetPasswordSchema, req.body);
    await authService.resetPassword(token, password);
    res.status(204).end();
});
