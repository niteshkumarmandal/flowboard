// apps/api/src/modules/workspaces/workspaces.test.ts
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app";
import { pool } from "../../db/client";
import { sendMail } from "../../lib/mailer";
import {
    extractToken,
    lastMailTo,
    resetDb,
    signupUser,
    signupVerifiedUser,
} from "../../test/helpers";

vi.mock("../../lib/mailer", () => ({ sendMail: vi.fn().mockResolvedValue(undefined) }));

const app = createApp();

beforeEach(async () => {
    await resetDb();
    vi.mocked(sendMail).mockClear();
});

afterAll(async () => {
    await pool.end();
});

// Small helper: "Authorization: Bearer <token>"
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

// Small helper: create a workspace as a given user, return its id.
async function createWorkspaceAs(accessToken: string, name = "Acme Team"): Promise<string> {
    const res = await request(app).post("/workspaces").set(bearer(accessToken)).send({ name });
    expect(res.status).toBe(201);
    return res.body.workspace.id as string;
}

describe("creating workspaces", () => {
    it("requires login", async () => {
        const res = await request(app).post("/workspaces").send({ name: "Acme" });
        expect(res.status).toBe(401);
    });

    it("requires a verified email", async () => {
        const { accessToken } = await signupUser(app); // NOT verified
        const res = await request(app)
            .post("/workspaces")
            .set(bearer(accessToken))
            .send({ name: "Acme" });
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("EMAIL_NOT_VERIFIED");
    });

    it("makes the creator the owner", async () => {
        const { accessToken } = await signupVerifiedUser(app);
        const res = await request(app)
            .post("/workspaces")
            .set(bearer(accessToken))
            .send({ name: "Acme Team" });

        expect(res.status).toBe(201);
        expect(res.body.workspace.role).toBe("owner");
        expect(res.body.workspace.slug).toMatch(/^acme-team-[0-9a-f]{6}$/);
    });

    it("validates the name", async () => {
        const { accessToken } = await signupVerifiedUser(app);
        const res = await request(app)
            .post("/workspaces")
            .set(bearer(accessToken))
            .send({ name: "A" });
        expect(res.status).toBe(400);
    });
});

describe("tenant isolation", () => {
    it("lists only MY workspaces", async () => {
        const asha = await signupVerifiedUser(app);
        const bob = await signupVerifiedUser(app);
        await createWorkspaceAs(asha.accessToken, "Ashas Space");
        await createWorkspaceAs(bob.accessToken, "Bobs Space");

        const res = await request(app).get("/workspaces").set(bearer(asha.accessToken));
        expect(res.body.workspaces).toHaveLength(1);
        expect(res.body.workspaces[0].name).toBe("Ashas Space");
    });

    it("returns 404 (not 403) to a non-member, so existence is not leaked", async () => {
        const asha = await signupVerifiedUser(app);
        const stranger = await signupVerifiedUser(app);
        const workspaceId = await createWorkspaceAs(asha.accessToken);

        const res = await request(app)
            .get(`/workspaces/${workspaceId}`)
            .set(bearer(stranger.accessToken));
        expect(res.status).toBe(404);

        const members = await request(app)
            .get(`/workspaces/${workspaceId}/members`)
            .set(bearer(stranger.accessToken));
        expect(members.status).toBe(404);
    });

    it("rejects a malformed id with 400 instead of crashing", async () => {
        const { accessToken } = await signupVerifiedUser(app);
        const res = await request(app).get("/workspaces/not-a-uuid").set(bearer(accessToken));
        expect(res.status).toBe(400);
    });
});

describe("invites", () => {
    it("full flow: owner invites, invitee accepts, role rules apply", async () => {
        const asha = await signupVerifiedUser(app, { email: "asha@example.com", name: "Asha" });
        const workspaceId = await createWorkspaceAs(asha.accessToken);

        // Owner invites Bob.
        const inviteRes = await request(app)
            .post(`/workspaces/${workspaceId}/invites`)
            .set(bearer(asha.accessToken))
            .send({ email: "bob@example.com", role: "member" });
        expect(inviteRes.status).toBe(201);
        // The response must NOT leak the token.
        expect(JSON.stringify(inviteRes.body)).not.toContain("token");

        // Capture the invite email BEFORE Bob signs up (Bob will also get a verification email).
        const inviteToken = extractToken(lastMailTo("bob@example.com").text);

        // Bob signs up, verifies, accepts.
        const bob = await signupVerifiedUser(app, { email: "bob@example.com", name: "Bob" });
        const accept = await request(app)
            .post("/invites/accept")
            .set(bearer(bob.accessToken))
            .send({ token: inviteToken });
        expect(accept.status).toBe(200);
        expect(accept.body.workspace.role).toBe("member");

        // Both appear in the member list.
        const members = await request(app)
            .get(`/workspaces/${workspaceId}/members`)
            .set(bearer(asha.accessToken));
        expect(members.body.members).toHaveLength(2);

        // The invite is single-use.
        const again = await request(app)
            .post("/invites/accept")
            .set(bearer(bob.accessToken))
            .send({ token: inviteToken });
        expect(again.status).toBe(400);

        // A MEMBER may not invite (policy says owners only).
        const memberInvite = await request(app)
            .post(`/workspaces/${workspaceId}/invites`)
            .set(bearer(bob.accessToken))
            .send({ email: "carol@example.com" });
        expect(memberInvite.status).toBe(403);
    });

    it("refuses an invite accepted by a different email address", async () => {
        const asha = await signupVerifiedUser(app, { email: "asha@example.com" });
        const workspaceId = await createWorkspaceAs(asha.accessToken);

        await request(app)
            .post(`/workspaces/${workspaceId}/invites`)
            .set(bearer(asha.accessToken))
            .send({ email: "bob@example.com" })
            .expect(201);
        const inviteToken = extractToken(lastMailTo("bob@example.com").text);

        // Mallory got hold of the link, but her account has a different email.
        const mallory = await signupVerifiedUser(app, { email: "mallory@example.com" });
        const res = await request(app)
            .post("/invites/accept")
            .set(bearer(mallory.accessToken))
            .send({ token: inviteToken });

        expect(res.status).toBe(403);
    });

    it("cannot invite someone who is already a member", async () => {
        const asha = await signupVerifiedUser(app, { email: "asha@example.com" });
        const workspaceId = await createWorkspaceAs(asha.accessToken);

        const res = await request(app)
            .post(`/workspaces/${workspaceId}/invites`)
            .set(bearer(asha.accessToken))
            .send({ email: "asha@example.com" });
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe("ALREADY_MEMBER");
    });
});
