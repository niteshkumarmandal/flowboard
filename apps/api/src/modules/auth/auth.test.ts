import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app";
import { pool } from "../../db/client";
import { sendMail } from "../../lib/mailer";
import {
    CLIENT_HEADER,
    extractToken,
    getRefreshCookie,
    getSetCookies,
    lastMailTo,
    resetDb,
    signupUser,
    signupVerifiedUser,
} from "../../test/helpers";

// Replace the real mailer with a spy for this whole file. Hoisted above the imports.
vi.mock("../../lib/mailer", () => ({ sendMail: vi.fn().mockResolvedValue(undefined) }));

const app = createApp();

beforeEach(async () => {
    await resetDb(); // empty database before EVERY test
    vi.mocked(sendMail).mockClear(); // forget emails from previous tests
});

afterAll(async () => {
    await pool.end(); // let the test process exit cleanly
});

// A helper: call /auth/refresh with a given cookie.
const refresh = (cookie: string) =>
    request(app).post("/auth/refresh").set("Cookie", cookie).set(CLIENT_HEADER, "web");

describe("signup", () => {
    it("creates an account, returns an access token and sets a secure refresh cookie", async () => {
        const { res } = await signupUser(app);

        expect(res.status).toBe(201);
        expect(res.body.accessToken).toEqual(expect.any(String));
        expect(res.body.user.emailVerified).toBe(false);

        // The response must never contain any password material.
        expect(JSON.stringify(res.body).toLowerCase()).not.toContain("password");

        // The refresh cookie must be HttpOnly and SameSite=Strict.
        const cookie = getSetCookies(res).find((c) => c.startsWith("refresh_token="));
        expect(cookie).toContain("HttpOnly");
        expect(cookie).toContain("SameSite=Strict");
    });

    it("sends a verification email", async () => {
        const { body } = await signupUser(app);
        const mail = lastMailTo(body.email);
        expect(mail.subject).toMatch(/verify/i);
        expect(extractToken(mail.text)).toBeTruthy();
    });

    it("rejects a short password with a 400 and field details", async () => {
        const { res } = await signupUser(app, { password: "short" });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
        expect(res.body.error.details[0].path).toBe("password");
    });

    it("rejects a duplicate email (even with different capitalisation) with 409", async () => {
        await signupUser(app, { email: "dup@example.com" });
        const { res } = await signupUser(app, { email: "DUP@Example.com" });
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("EMAIL_TAKEN");
    });
});

describe("login", () => {
    it("logs in with the right password", async () => {
        const { body } = await signupUser(app);
        const res = await request(app)
            .post("/auth/login")
            .send({ email: body.email, password: body.password });

        expect(res.status).toBe(200);
        expect(res.body.accessToken).toEqual(expect.any(String));
        expect(getRefreshCookie(res)).toContain("refresh_token=");
    });

    it("gives the SAME error for a wrong password and an unknown email", async () => {
        const { body } = await signupUser(app);

        const wrongPassword = await request(app)
            .post("/auth/login")
            .send({ email: body.email, password: "totally-wrong-password" });
        const unknownEmail = await request(app)
            .post("/auth/login")
            .send({ email: "nobody@example.com", password: "whatever-password-1" });

        expect(wrongPassword.status).toBe(401);
        expect(unknownEmail.status).toBe(401);
        // Identical bodies, so an attacker cannot tell which emails exist.
        expect(wrongPassword.body).toEqual(unknownEmail.body);
    });
});

describe("/auth/me", () => {
    it("requires an access token", async () => {
        const res = await request(app).get("/auth/me");
        expect(res.status).toBe(401);
    });

    it("returns the current user with a valid token", async () => {
        const { accessToken, body } = await signupUser(app);
        const res = await request(app)
            .get("/auth/me")
            .set("Authorization", `Bearer ${accessToken}`);
        expect(res.status).toBe(200);
        expect(res.body.user.email).toBe(body.email);
    });

    it("rejects a forged token", async () => {
        const res = await request(app)
            .get("/auth/me")
            .set("Authorization", "Bearer not.a.real.token");
        expect(res.status).toBe(401);
    });
});

describe("refresh tokens", () => {
    it("rotates: returns a new cookie and invalidates the old one", async () => {
        const { refreshCookie: cookieA } = await signupUser(app);

        const first = await refresh(cookieA);
        expect(first.status).toBe(200);
        const cookieB = getRefreshCookie(first);
        expect(cookieB).not.toBe(cookieA); // a different token was issued

        // Using the OLD token again must fail.
        const reuse = await refresh(cookieA);
        expect(reuse.status).toBe(401);
    });

    it("detects reuse and revokes the whole family (the new token dies too)", async () => {
        const { refreshCookie: cookieA } = await signupUser(app);

        const first = await refresh(cookieA);
        const cookieB = getRefreshCookie(first);

        await refresh(cookieA).expect(401); // attacker replays the stolen old token

        // The legitimate user's NEWEST token must now be dead as well.
        const afterReuse = await refresh(cookieB);
        expect(afterReuse.status).toBe(401);
    });

    it("requires the client header (CSRF defence)", async () => {
        const { refreshCookie } = await signupUser(app);
        const res = await request(app).post("/auth/refresh").set("Cookie", refreshCookie);
        expect(res.status).toBe(403);
    });

    it("fails without any cookie", async () => {
        const res = await request(app).post("/auth/refresh").set(CLIENT_HEADER, "web");
        expect(res.status).toBe(401);
    });
});

describe("logout", () => {
    it("ends the session so the refresh token no longer works", async () => {
        const { refreshCookie } = await signupUser(app);

        await request(app)
            .post("/auth/logout")
            .set("Cookie", refreshCookie)
            .set(CLIENT_HEADER, "web")
            .expect(204);

        const res = await refresh(refreshCookie);
        expect(res.status).toBe(401);
    });
});

describe("email verification", () => {
    it("verifies once, then the link is dead", async () => {
        const { body, accessToken } = await signupUser(app);
        const token = extractToken(lastMailTo(body.email).text);

        await request(app).post("/auth/verify-email").send({ token }).expect(204);

        const me = await request(app).get("/auth/me").set("Authorization", `Bearer ${accessToken}`);
        expect(me.body.user.emailVerified).toBe(true);

        // Single use.
        const again = await request(app).post("/auth/verify-email").send({ token });
        expect(again.status).toBe(400);
        expect(again.body.error.code).toBe("INVALID_TOKEN");
    });
});

describe("password reset", () => {
    it("resets the password, logs out every session, and the old password stops working", async () => {
        const { body, refreshCookie } = await signupVerifiedUser(app);

        await request(app).post("/auth/password/forgot").send({ email: body.email }).expect(202);
        const token = extractToken(lastMailTo(body.email).text);

        await request(app)
            .post("/auth/password/reset")
            .send({ token, password: "a-brand-new-password-1" })
            .expect(204);

        // Old password no longer works.
        await request(app)
            .post("/auth/login")
            .send({ email: body.email, password: body.password })
            .expect(401);

        // New password works.
        await request(app)
            .post("/auth/login")
            .send({ email: body.email, password: "a-brand-new-password-1" })
            .expect(200);

        // The session that existed BEFORE the reset is dead.
        await refresh(refreshCookie).expect(401);
    });

    it("answers 202 and sends nothing for an unknown email", async () => {
        vi.mocked(sendMail).mockClear();
        const res = await request(app)
            .post("/auth/password/forgot")
            .send({ email: "ghost@example.com" });
        expect(res.status).toBe(202);
        expect(vi.mocked(sendMail)).not.toHaveBeenCalled();
    });
});
