import { makeMentionToken } from "@flowboard/shared";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../app";
import { pool } from "../../db/client";
import { sendMail } from "../../lib/mailer";
import {
    bearer,
    createWorkspace,
    joinWorkspace,
    resetDb,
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

// owner + workspace + board + list + card
async function setup() {
    const owner = await signupVerifiedUser(app);
    const t = bearer(owner.accessToken);
    const workspaceId = await createWorkspace(app, owner.accessToken);
    const board = (
        await request(app)
            .post(`/workspaces/${workspaceId}/boards`)
            .set(t)
            .send({ title: "B" })
            .expect(201)
    ).body.board;
    const list = (
        await request(app).post(`/boards/${board.id}/lists`).set(t).send({ title: "L" }).expect(201)
    ).body.list;
    const card = (
        await request(app)
            .post(`/lists/${list.id}/cards`)
            .set(t)
            .send({ title: "Card" })
            .expect(201)
    ).body.card;
    return { owner, t, workspaceId, board, card, ownerId: owner.res.body.user.id as string };
}

const idOf = (user: { res: { body: { user: { id: string } } } }) => user.res.body.user.id;

describe("comments", () => {
    it("members can comment; viewers can read but not write", async () => {
        const { owner, t, workspaceId, card } = await setup();
        const viewer = await joinWorkspace(app, owner, workspaceId, "viewer");
        const v = bearer(viewer.accessToken);

        await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(t)
            .send({ body: "Hello" })
            .expect(201);

        const list = await request(app).get(`/cards/${card.id}/comments`).set(v).expect(200);
        expect(list.body.items).toHaveLength(1);

        await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(v)
            .send({ body: "Nope" })
            .expect(403);
    });

    it("validates the body", async () => {
        const { t, card } = await setup();
        await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(t)
            .send({ body: "   " })
            .expect(400);
        await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(t)
            .send({ body: "x".repeat(5001) })
            .expect(400);
    });

    it("stores mentions of workspace members and silently drops everyone else", async () => {
        const { owner, t, workspaceId, card } = await setup();
        const bob = await joinWorkspace(app, owner, workspaceId, "member");
        const stranger = await signupVerifiedUser(app); // not in the workspace

        const body = `Hi ${makeMentionToken(idOf(bob), "Bob")} and ${makeMentionToken(idOf(stranger), "Stranger")}`;
        const res = await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(t)
            .send({ body })
            .expect(201);

        expect(res.body.comment.mentionIds).toEqual([idOf(bob)]); // the stranger was dropped
    });

    it("rejects more than 20 mentions", async () => {
        const { t, card } = await setup();
        const fakeIds = Array.from(
            { length: 21 },
            (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
        );
        const body = fakeIds.map((id) => makeMentionToken(id, "x")).join(" ");
        const res = await request(app).post(`/cards/${card.id}/comments`).set(t).send({ body });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("TOO_MANY_MENTIONS");
    });

    it("only the author edits; the author or an owner deletes", async () => {
        const { owner, t, workspaceId, card } = await setup();
        const bob = await joinWorkspace(app, owner, workspaceId, "member");
        const carol = await joinWorkspace(app, owner, workspaceId, "member");
        const b = bearer(bob.accessToken);
        const c = bearer(carol.accessToken);

        const created = await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(b)
            .send({ body: "Bob's comment" })
            .expect(201);
        const id = created.body.comment.id as string;

        await request(app).patch(`/comments/${id}`).set(c).send({ body: "hijack" }).expect(403); // not the author
        await request(app).patch(`/comments/${id}`).set(t).send({ body: "owner edit" }).expect(403); // owners do not edit others
        const edited = await request(app)
            .patch(`/comments/${id}`)
            .set(b)
            .send({ body: "Edited" })
            .expect(200);
        expect(edited.body.comment.editedAt).not.toBeNull();

        await request(app).delete(`/comments/${id}`).set(c).expect(403); // another member cannot delete it
        await request(app).delete(`/comments/${id}`).set(t).expect(204); // the owner can (moderation)
    });

    it("paginates newest first with a cursor", async () => {
        const { t, card } = await setup();
        for (let i = 1; i <= 5; i++) {
            await request(app)
                .post(`/cards/${card.id}/comments`)
                .set(t)
                .send({ body: `Comment ${i}` })
                .expect(201);
        }

        const first = await request(app)
            .get(`/cards/${card.id}/comments?limit=2`)
            .set(t)
            .expect(200);
        expect(first.body.items.map((c: { body: string }) => c.body)).toEqual([
            "Comment 5",
            "Comment 4",
        ]);

        const second = await request(app)
            .get(`/cards/${card.id}/comments?limit=2&cursor=${first.body.nextCursor}`)
            .set(t)
            .expect(200);
        expect(second.body.items.map((c: { body: string }) => c.body)).toEqual([
            "Comment 3",
            "Comment 2",
        ]);
    });

    it("blocks writes on an archived board, and hides everything from outsiders", async () => {
        const { t, board, card } = await setup();
        const outsider = await signupVerifiedUser(app);

        await request(app)
            .get(`/cards/${card.id}/comments`)
            .set(bearer(outsider.accessToken))
            .expect(404);
        await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(bearer(outsider.accessToken))
            .send({ body: "hi" })
            .expect(404);

        await request(app).patch(`/boards/${board.id}`).set(t).send({ archived: true }).expect(200);
        const blocked = await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(t)
            .send({ body: "late" });
        expect(blocked.status).toBe(409);
        expect(blocked.body.error.code).toBe("BOARD_ARCHIVED");
    });
});
