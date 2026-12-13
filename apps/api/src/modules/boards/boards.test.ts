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

// ----- small helpers that keep tests readable -----
async function createBoard(token: string, workspaceId: string, title = "Board") {
    const res = await request(app)
        .post(`/workspaces/${workspaceId}/boards`)
        .set(bearer(token))
        .send({ title })
        .expect(201);
    return res.body.board as { id: string; title: string };
}

async function createList(token: string, boardId: string, title: string) {
    const res = await request(app)
        .post(`/boards/${boardId}/lists`)
        .set(bearer(token))
        .send({ title })
        .expect(201);
    return res.body.list as { id: string; title: string; position: string };
}

async function detail(token: string, boardId: string) {
    const res = await request(app).get(`/boards/${boardId}`).set(bearer(token)).expect(200);
    return res.body as {
        lists: { id: string; title: string }[];
        cards: { id: string; title: string; listId: string }[];
        role: string;
    };
}

// A workspace with an owner, ready to use.
async function setup() {
    const owner = await signupVerifiedUser(app);
    const workspaceId = await createWorkspace(app, owner.accessToken);
    return { owner, workspaceId };
}

describe("board permissions", () => {
    it("members can write, viewers can only read", async () => {
        const { owner, workspaceId } = await setup();
        const viewer = await joinWorkspace(app, owner, workspaceId, "viewer");

        // A viewer cannot create a board...
        await request(app)
            .post(`/workspaces/${workspaceId}/boards`)
            .set(bearer(viewer.accessToken))
            .send({ title: "Nope" })
            .expect(403);

        const board = await createBoard(owner.accessToken, workspaceId);

        // ...but can read it (and sees their own role)...
        const d = await detail(viewer.accessToken, board.id);
        expect(d.role).toBe("viewer");

        // ...and cannot add a list.
        await request(app)
            .post(`/boards/${board.id}/lists`)
            .set(bearer(viewer.accessToken))
            .send({ title: "Nope" })
            .expect(403);
    });

    it("only owners can delete a board", async () => {
        const { owner, workspaceId } = await setup();
        const member = await joinWorkspace(app, owner, workspaceId, "member");
        const board = await createBoard(owner.accessToken, workspaceId);

        await request(app)
            .delete(`/boards/${board.id}`)
            .set(bearer(member.accessToken))
            .expect(403);
        await request(app).delete(`/boards/${board.id}`).set(bearer(owner.accessToken)).expect(204);
        await request(app).get(`/boards/${board.id}`).set(bearer(owner.accessToken)).expect(404);
    });
});

describe("tenant isolation", () => {
    it("an outsider gets 404 on every nested resource, never 403", async () => {
        const { owner, workspaceId } = await setup();
        const board = await createBoard(owner.accessToken, workspaceId);
        const list = await createList(owner.accessToken, board.id, "To do");
        const card = await request(app)
            .post(`/lists/${list.id}/cards`)
            .set(bearer(owner.accessToken))
            .send({ title: "Secret" })
            .expect(201);

        const outsider = await signupVerifiedUser(app);
        const t = bearer(outsider.accessToken);

        await request(app).get(`/boards/${board.id}`).set(t).expect(404);
        await request(app).get(`/workspaces/${workspaceId}/boards`).set(t).expect(404);
        await request(app)
            .post(`/boards/${board.id}/lists`)
            .set(t)
            .send({ title: "x" })
            .expect(404);
        await request(app).patch(`/lists/${list.id}`).set(t).send({ title: "x" }).expect(404);
        await request(app).get(`/cards/${card.body.card.id}`).set(t).expect(404);
        await request(app).delete(`/cards/${card.body.card.id}`).set(t).expect(404);
    });

    it("rejects malformed ids and bodies with 400", async () => {
        const { owner, workspaceId } = await setup();
        const t = bearer(owner.accessToken);

        await request(app).get("/boards/not-a-uuid").set(t).expect(400);
        await request(app).post(`/workspaces/${workspaceId}/boards`).set(t).send({}).expect(400);
        await request(app).patch("/boards/not-a-uuid").set(t).send({ title: "x" }).expect(400);
    });
});

describe("pagination", () => {
    it("returns every board exactly once, newest first, across pages", async () => {
        const { owner, workspaceId } = await setup();
        const created: string[] = [];
        for (let i = 0; i < 5; i++) {
            created.push((await createBoard(owner.accessToken, workspaceId, `Board ${i}`)).id);
        }

        const seen: string[] = [];
        const createdAts: string[] = [];
        let cursor: string | null = null;
        let pages = 0;

        do {
            const res = await request(app)
                .get(`/workspaces/${workspaceId}/boards`)
                .query({ limit: 2, ...(cursor ? { cursor } : {}) })
                .set(bearer(owner.accessToken))
                .expect(200);

            for (const item of res.body.items as { id: string; createdAt: string }[]) {
                seen.push(item.id);
                createdAts.push(item.createdAt);
            }
            cursor = res.body.nextCursor as string | null;
            pages += 1;
        } while (cursor);

        expect(pages).toBe(3); // 2 + 2 + 1
        expect(new Set(seen).size).toBe(5); // no duplicates
        expect([...seen].sort()).toEqual([...created].sort()); // no omissions
        // Newest first: timestamps never increase as we go down the pages.
        expect(createdAts).toEqual([...createdAts].sort().reverse());
    });

    it("rejects a garbage cursor and an oversized limit", async () => {
        const { owner, workspaceId } = await setup();
        const t = bearer(owner.accessToken);

        const bad = await request(app)
            .get(`/workspaces/${workspaceId}/boards?cursor=garbage`)
            .set(t);
        expect(bad.status).toBe(400);
        expect(bad.body.error.code).toBe("INVALID_CURSOR");

        await request(app).get(`/workspaces/${workspaceId}/boards?limit=1000`).set(t).expect(400);
    });
});

describe("archiving", () => {
    it("hides archived boards by default and makes them read-only", async () => {
        const { owner, workspaceId } = await setup();
        const t = bearer(owner.accessToken);
        const board = await createBoard(owner.accessToken, workspaceId, "Old project");

        await request(app).patch(`/boards/${board.id}`).set(t).send({ archived: true }).expect(200);

        // Hidden from the default list, visible with ?archived=true
        const active = await request(app).get(`/workspaces/${workspaceId}/boards`).set(t);
        expect(active.body.items).toHaveLength(0);
        const archived = await request(app)
            .get(`/workspaces/${workspaceId}/boards?archived=true`)
            .set(t);
        expect(archived.body.items).toHaveLength(1);

        // Read-only: writes are refused with BOARD_ARCHIVED
        const blocked = await request(app)
            .post(`/boards/${board.id}/lists`)
            .set(t)
            .send({ title: "x" });
        expect(blocked.status).toBe(409);
        expect(blocked.body.error.code).toBe("BOARD_ARCHIVED");

        // ...until it is un-archived
        await request(app)
            .patch(`/boards/${board.id}`)
            .set(t)
            .send({ archived: false })
            .expect(200);
        await request(app)
            .post(`/boards/${board.id}/lists`)
            .set(t)
            .send({ title: "x" })
            .expect(201);
    });
});

describe("lists", () => {
    it("are returned in position order and can be reordered", async () => {
        const { owner, workspaceId } = await setup();
        const t = bearer(owner.accessToken);
        const board = await createBoard(owner.accessToken, workspaceId);
        const a = await createList(owner.accessToken, board.id, "A");
        const b = await createList(owner.accessToken, board.id, "B");
        const c = await createList(owner.accessToken, board.id, "C");

        expect((await detail(owner.accessToken, board.id)).lists.map((l) => l.title)).toEqual([
            "A",
            "B",
            "C",
        ]);

        // Move C to the very top
        await request(app)
            .post(`/lists/${c.id}/move`)
            .set(t)
            .send({ prevListId: null })
            .expect(200);
        expect((await detail(owner.accessToken, board.id)).lists.map((l) => l.title)).toEqual([
            "C",
            "A",
            "B",
        ]);

        // Move A to after B (the end)
        await request(app)
            .post(`/lists/${a.id}/move`)
            .set(t)
            .send({ prevListId: b.id })
            .expect(200);
        expect((await detail(owner.accessToken, board.id)).lists.map((l) => l.title)).toEqual([
            "C",
            "B",
            "A",
        ]);

        // A list cannot be placed after itself / after a list that is not a sibling
        const bad = await request(app)
            .post(`/lists/${a.id}/move`)
            .set(t)
            .send({ prevListId: a.id });
        expect(bad.status).toBe(400);
    });

    it("deleting a list deletes its cards", async () => {
        const { owner, workspaceId } = await setup();
        const t = bearer(owner.accessToken);
        const board = await createBoard(owner.accessToken, workspaceId);
        const list = await createList(owner.accessToken, board.id, "Temp");
        await request(app)
            .post(`/lists/${list.id}/cards`)
            .set(t)
            .send({ title: "Doomed" })
            .expect(201);

        await request(app).delete(`/lists/${list.id}`).set(t).expect(204);

        const d = await detail(owner.accessToken, board.id);
        expect(d.lists).toHaveLength(0);
        expect(d.cards).toHaveLength(0);
    });
});

describe("labels", () => {
    it("enforces unique names per board and validates colors", async () => {
        const { owner, workspaceId } = await setup();
        const t = bearer(owner.accessToken);
        const board = await createBoard(owner.accessToken, workspaceId);

        await request(app)
            .post(`/boards/${board.id}/labels`)
            .set(t)
            .send({ name: "bug", color: "#ff0000" })
            .expect(201);

        const dup = await request(app)
            .post(`/boards/${board.id}/labels`)
            .set(t)
            .send({ name: "bug", color: "#00ff00" });
        expect(dup.status).toBe(409);
        expect(dup.body.error.code).toBe("LABEL_EXISTS");

        await request(app)
            .post(`/boards/${board.id}/labels`)
            .set(t)
            .send({ name: "x", color: "red" })
            .expect(400);
    });
});
