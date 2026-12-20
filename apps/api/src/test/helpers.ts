import { sql } from "drizzle-orm";
import type { Express } from "express";
import request from "supertest";
import type { Response } from "supertest";
import { vi } from "vitest";
import { CLIENT_HEADER_NAME } from "../config/constants";
import { db } from "../db/client";
import { sendMail, type MailMessage } from "../lib/mailer";

export const CLIENT_HEADER = CLIENT_HEADER_NAME;

// Empty every table so each test starts from nothing.
// CASCADE handles foreign keys; RESTART IDENTITY resets counters.
export async function resetDb(): Promise<void> {
    await db.execute(
        sql`TRUNCATE TABLE notifications, activity, outbox_events, comment_mentions, comments,
        card_assignees, card_labels, cards, labels, lists, boards,
        invites, memberships, workspaces, one_time_tokens, refresh_tokens, users
        RESTART IDENTITY CASCADE`,
    );
}

// ---------- reading emails the app "sent" ----------

// Find the most recent email sent to an address (the mailer is mocked in test files).
export function lastMailTo(email: string): MailMessage {
    const calls = vi.mocked(sendMail).mock.calls;
    for (let i = calls.length - 1; i >= 0; i--) {
        const message = calls[i]?.[0];
        if (message && message.to === email) return message;
    }
    throw new Error(`No email was sent to ${email}`);
}

// Pull the token out of a link like  http://localhost:5173/verify-email?token=abc123
export function extractToken(mailText: string): string {
    const match = /token=([A-Za-z0-9_-]+)/.exec(mailText);
    if (!match?.[1]) throw new Error("No token found in email text");
    return match[1];
}

// ---------- reading cookies from a response ----------

export function getSetCookies(res: Response): string[] {
    const raw: unknown = res.headers["set-cookie"];
    return Array.isArray(raw) ? (raw as string[]) : [];
}

// Returns just "refresh_token=abc..." (no flags), ready to send back in a Cookie header.
export function getRefreshCookie(res: Response): string {
    const cookie = getSetCookies(res).find((c) => c.startsWith("refresh_token="));
    if (!cookie) throw new Error("Response did not set a refresh_token cookie");
    const pair = cookie.split(";")[0];
    if (!pair) throw new Error("Malformed cookie");
    return pair;
}

// ---------- creating users ----------

let counter = 0;

export async function signupUser(
    app: Express,
    overrides: Partial<{ email: string; password: string; name: string }> = {},
) {
    counter += 1;
    const body = {
        email: `user${counter}@example.com`,
        password: "correct-horse-battery",
        name: "Test User",
        ...overrides,
    };
    const res = await request(app).post("/auth/signup").send(body);
    return {
        res,
        body,
        accessToken: res.body.accessToken as string,
        refreshCookie: res.status === 201 ? getRefreshCookie(res) : "",
    };
}

// Sign up AND verify the email (reads the verification token from the fake mailbox).
export async function signupVerifiedUser(
    app: Express,
    overrides: Partial<{ email: string; password: string; name: string }> = {},
) {
    const user = await signupUser(app, overrides);
    const token = extractToken(lastMailTo(user.body.email).text);
    await request(app).post("/auth/verify-email").send({ token }).expect(204);
    return user;
}

// { Authorization: "Bearer <token>" }
export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

// Create a workspace as the given user and return its id.
export async function createWorkspace(
    app: Express,
    accessToken: string,
    name = "Acme Team",
): Promise<string> {
    const res = await request(app).post("/workspaces").set(bearer(accessToken)).send({ name });
    if (res.status !== 201) throw new Error(`createWorkspace failed: ${res.status}`);
    return res.body.workspace.id as string;
}

let joinCounter = 0;

// Create a NEW verified user and add them to the workspace with the given role,
// using the real invite flow. Returns that user (with accessToken and body.email).
export async function joinWorkspace(
    app: Express,
    owner: { accessToken: string },
    workspaceId: string,
    role: "member" | "viewer",
) {
    joinCounter += 1;
    const email = `joiner${joinCounter}@example.com`;

    await request(app)
        .post(`/workspaces/${workspaceId}/invites`)
        .set(bearer(owner.accessToken))
        .send({ email, role })
        .expect(201);
    const inviteToken = extractToken(lastMailTo(email).text); // read BEFORE signup (which sends another mail)

    const user = await signupVerifiedUser(app, { email });
    await request(app)
        .post("/invites/accept")
        .set(bearer(user.accessToken))
        .send({ token: inviteToken })
        .expect(200);

    return user;
}
