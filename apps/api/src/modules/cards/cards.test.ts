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

interface Card {
    id: string;
    title: string;
    listId: string;
    position: string;
    version: number;
    labelIds: string[];
    assigneeIds: string[];
    dueAt: string | null;
}

// Workspace + board + two lists, owned by a fresh user.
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
    const todo = (
        await request(app)
            .post(`/boards/${board.id}/lists`)
            .set(t)
            .send({ title: "To do" })
            .expect(201)
    ).body.list;
    const done = (
        await request(app)
            .post(`/boards/${board.id}/lists`)
            .set(t)
            .send({ title: "Done" })
            .expect(201)
    ).body.list;
    return { owner, t, workspaceId, board, todo, done };
}

async function addCard(t: Record<string, string>, listId: string, title: string): Promise<Card> {
    const res = await request(app)
        .post(`/lists/${listId}/cards`)
        .set(t)
        .send({ title })
        .expect(201);
    return res.body.card as Card;
}

// Titles of the cards in one list, in display order.
async function titlesIn(
    t: Record<string, string>,
    boardId: string,
    listId: string,
): Promise<string[]> {
    const res = await request(app).get(`/boards/${boardId}`).set(t).expect(200);
    return (res.body.cards as Card[]).filter((c) => c.listId === listId).map((c) => c.title);
}

describe("creating cards", () => {
    it("appends each new card to the bottom with increasing positions", async () => {
        const { t, board, todo } = await setup();
        const a = await addCard(t, todo.id, "A");
        const b = await addCard(t, todo.id, "B");
        const c = await addCard(t, todo.id, "C");

        expect(a.version).toBe(1);
        expect(a.position < b.position && b.position < c.position).toBe(true);
        expect(await titlesIn(t, board.id, todo.id)).toEqual(["A", "B", "C"]);
    });

    it("never produces duplicate positions under concurrent creation (row lock)", async () => {
        const { t, todo } = await setup();

        // 8 requests fired at the SAME time into the same list.
        const results = await Promise.all(
            Array.from({ length: 8 }, (_, i) =>
                request(app)
                    .post(`/lists/${todo.id}/cards`)
                    .set(t)
                    .send({ title: `Card ${i}` }),
            ),
        );

        expect(results.every((r) => r.status === 201)).toBe(true);
        const positions = results.map((r) => (r.body.card as Card).position);
        expect(new Set(positions).size).toBe(8); // all different
    });

    it("validates input", async () => {
        const { t, todo } = await setup();
        await request(app).post(`/lists/${todo.id}/cards`).set(t).send({ title: "" }).expect(400);
        await request(app)
            .post(`/lists/${todo.id}/cards`)
            .set(t)
            .send({ title: "x", dueAt: "tomorrow" })
            .expect(400);
    });
});

describe("moving cards", () => {
    it("reorders inside a list using prevCardId", async () => {
        const { t, board, todo } = await setup();
        const a = await addCard(t, todo.id, "A");
        await addCard(t, todo.id, "B");
        const c = await addCard(t, todo.id, "C");

        // C right after A  =>  A, C, B
        await request(app)
            .post(`/cards/${c.id}/move`)
            .set(t)
            .send({ listId: todo.id, prevCardId: a.id })
            .expect(200);
        expect(await titlesIn(t, board.id, todo.id)).toEqual(["A", "C", "B"]);

        // C to the very top  =>  C, A, B
        await request(app)
            .post(`/cards/${c.id}/move`)
            .set(t)
            .send({ listId: todo.id, prevCardId: null })
            .expect(200);
        expect(await titlesIn(t, board.id, todo.id)).toEqual(["C", "A", "B"]);
    });

    it("moves a card to another list of the same board", async () => {
        const { t, board, todo, done } = await setup();
        const a = await addCard(t, todo.id, "A");
        await addCard(t, todo.id, "B");

        const res = await request(app)
            .post(`/cards/${a.id}/move`)
            .set(t)
            .send({ listId: done.id, prevCardId: null })
            .expect(200);
        expect(res.body.card.listId).toBe(done.id);
        expect(res.body.card.version).toBe(1); // moves do NOT bump the version

        expect(await titlesIn(t, board.id, todo.id)).toEqual(["B"]);
        expect(await titlesIn(t, board.id, done.id)).toEqual(["A"]);
    });

    it("refuses a target list from another board or workspace (404)", async () => {
        const { t, todo, workspaceId } = await setup();
        const a = await addCard(t, todo.id, "A");

        // A list on a DIFFERENT board in the same workspace
        const other = (
            await request(app)
                .post(`/workspaces/${workspaceId}/boards`)
                .set(t)
                .send({ title: "Other" })
                .expect(201)
        ).body.board;
        const foreign = (
            await request(app)
                .post(`/boards/${other.id}/lists`)
                .set(t)
                .send({ title: "Foreign" })
                .expect(201)
        ).body.list;

        await request(app)
            .post(`/cards/${a.id}/move`)
            .set(t)
            .send({ listId: foreign.id, prevCardId: null })
            .expect(404);
    });

    it("rejects a prevCardId that is not in the target list", async () => {
        const { t, todo, done } = await setup();
        const a = await addCard(t, todo.id, "A");
        const inDone = await addCard(t, done.id, "D");

        // "place A after D" but target list is todo (D lives in done)
        const res = await request(app)
            .post(`/cards/${a.id}/move`)
            .set(t)
            .send({ listId: todo.id, prevCardId: inDone.id });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("INVALID_PLACEMENT");
    });
});

describe("editing cards (optimistic concurrency)", () => {
    it("bumps the version and rejects a stale version with 409", async () => {
        const { t, todo } = await setup();
        const card = await addCard(t, todo.id, "Original");

        const first = await request(app)
            .patch(`/cards/${card.id}`)
            .set(t)
            .send({ version: 1, title: "Edited" })
            .expect(200);
        expect(first.body.card.version).toBe(2);

        // Someone still holding version 1 tries to save:
        const stale = await request(app)
            .patch(`/cards/${card.id}`)
            .set(t)
            .send({ version: 1, description: "Late" });
        expect(stale.status).toBe(409);
        expect(stale.body.error.code).toBe("VERSION_CONFLICT");
        expect(stale.body.error.details.currentVersion).toBe(2);

        // The stale write changed nothing:
        const current = await request(app).get(`/cards/${card.id}`).set(t).expect(200);
        expect(current.body.card.title).toBe("Edited");
        expect(current.body.card.description).toBeNull();
    });

    it("only changes the fields sent; null clears a field", async () => {
        const { t, todo } = await setup();
        const card = await addCard(t, todo.id, "Keep me");

        await request(app)
            .patch(`/cards/${card.id}`)
            .set(t)
            .send({ version: 1, description: "Details", dueAt: "2026-12-24T10:00:00Z" })
            .expect(200);
        const cleared = await request(app)
            .patch(`/cards/${card.id}`)
            .set(t)
            .send({ version: 2, dueAt: null })
            .expect(200);

        expect(cleared.body.card.title).toBe("Keep me"); // untouched
        expect(cleared.body.card.description).toBe("Details"); // untouched
        expect(cleared.body.card.dueAt).toBeNull(); // cleared
    });

    it("rejects an empty update", async () => {
        const { t, todo } = await setup();
        const card = await addCard(t, todo.id, "X");
        await request(app).patch(`/cards/${card.id}`).set(t).send({ version: 1 }).expect(400);
    });
});

describe("labels and assignees", () => {
    it("sets labels, replaces them, and refuses labels from another board", async () => {
        const { t, workspaceId, board, todo } = await setup();
        const card = await addCard(t, todo.id, "Tagged");

        const bug = (
            await request(app)
                .post(`/boards/${board.id}/labels`)
                .set(t)
                .send({ name: "bug", color: "#ff0000" })
                .expect(201)
        ).body.label;
        const ui = (
            await request(app)
                .post(`/boards/${board.id}/labels`)
                .set(t)
                .send({ name: "ui", color: "#0000ff" })
                .expect(201)
        ).body.label;

        const both = await request(app)
            .put(`/cards/${card.id}/labels`)
            .set(t)
            .send({ labelIds: [bug.id, ui.id] })
            .expect(200);
        expect([...both.body.card.labelIds].sort()).toEqual([bug.id, ui.id].sort());

        const one = await request(app)
            .put(`/cards/${card.id}/labels`)
            .set(t)
            .send({ labelIds: [ui.id] })
            .expect(200);
        expect(one.body.card.labelIds).toEqual([ui.id]); // replaced, not merged

        // A label that belongs to a DIFFERENT board is refused.
        const otherBoard = (
            await request(app)
                .post(`/workspaces/${workspaceId}/boards`)
                .set(t)
                .send({ title: "Other" })
                .expect(201)
        ).body.board;
        const foreign = (
            await request(app)
                .post(`/boards/${otherBoard.id}/labels`)
                .set(t)
                .send({ name: "x", color: "#123456" })
                .expect(201)
        ).body.label;
        const bad = await request(app)
            .put(`/cards/${card.id}/labels`)
            .set(t)
            .send({ labelIds: [foreign.id] });
        expect(bad.status).toBe(400);
        expect(bad.body.error.code).toBe("INVALID_LABELS");
    });

    it("deleting a label removes it from cards", async () => {
        const { t, board, todo } = await setup();
        const card = await addCard(t, todo.id, "Tagged");
        const label = (
            await request(app)
                .post(`/boards/${board.id}/labels`)
                .set(t)
                .send({ name: "tmp", color: "#abcdef" })
                .expect(201)
        ).body.label;
        await request(app)
            .put(`/cards/${card.id}/labels`)
            .set(t)
            .send({ labelIds: [label.id] })
            .expect(200);

        await request(app).delete(`/labels/${label.id}`).set(t).expect(204);

        const after = await request(app).get(`/cards/${card.id}`).set(t).expect(200);
        expect(after.body.card.labelIds).toEqual([]);
    });

    it("only workspace members can be assigned", async () => {
        const { owner, t, workspaceId, todo } = await setup();
        const card = await addCard(t, todo.id, "Assign me");
        const teammate = await joinWorkspace(app, owner, workspaceId, "member");
        const stranger = await signupVerifiedUser(app);

        const me = (await request(app).get("/auth/me").set(t)).body.user.id as string;
        const mate = (await request(app).get("/auth/me").set(bearer(teammate.accessToken))).body
            .user.id as string;
        const outsider = (await request(app).get("/auth/me").set(bearer(stranger.accessToken))).body
            .user.id as string;

        const ok = await request(app)
            .put(`/cards/${card.id}/assignees`)
            .set(t)
            .send({ userIds: [me, mate] })
            .expect(200);
        expect(ok.body.card.assigneeIds).toHaveLength(2);

        const bad = await request(app)
            .put(`/cards/${card.id}/assignees`)
            .set(t)
            .send({ userIds: [outsider] });
        expect(bad.status).toBe(400);
        expect(bad.body.error.code).toBe("INVALID_ASSIGNEES");
    });
});

describe("card permissions", () => {
    it("viewers can read but not edit, move or delete", async () => {
        const { owner, t, workspaceId, todo } = await setup();
        const card = await addCard(t, todo.id, "Look only");
        const viewer = await joinWorkspace(app, owner, workspaceId, "viewer");
        const v = bearer(viewer.accessToken);

        await request(app).get(`/cards/${card.id}`).set(v).expect(200);
        await request(app)
            .patch(`/cards/${card.id}`)
            .set(v)
            .send({ version: 1, title: "x" })
            .expect(403);
        await request(app)
            .post(`/cards/${card.id}/move`)
            .set(v)
            .send({ listId: todo.id, prevCardId: null })
            .expect(403);
        await request(app).delete(`/cards/${card.id}`).set(v).expect(403);
        await request(app).post(`/lists/${todo.id}/cards`).set(v).send({ title: "x" }).expect(403);
    });

    it("members can delete cards", async () => {
        const { t, todo } = await setup();
        const card = await addCard(t, todo.id, "Bye");
        await request(app).delete(`/cards/${card.id}`).set(t).expect(204);
        await request(app).get(`/cards/${card.id}`).set(t).expect(404);
    });
});
