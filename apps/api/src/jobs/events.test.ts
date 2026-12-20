import { makeMentionToken } from "@flowboard/shared";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { pool } from "../db/client";
import { outboxEvents } from "../db/schema";
import { db } from "../db/client";
import { sendMail } from "../lib/mailer";
import {
    bearer,
    createWorkspace,
    joinWorkspace,
    resetDb,
    signupVerifiedUser,
} from "../test/helpers";
import { handleDomainEvent } from "./handlers/domainEvents";
import { flushOutbox } from "./outbox";

vi.mock("../lib/mailer", () => ({ sendMail: vi.fn().mockResolvedValue(undefined) }));

const app = createApp();

beforeEach(async () => {
    await resetDb();
    vi.mocked(sendMail).mockClear();
});
afterAll(async () => {
    await pool.end();
});

type User = Awaited<ReturnType<typeof signupVerifiedUser>>;
const idOf = (user: User) => user.res.body.user.id as string;

async function setup() {
    const owner = await signupVerifiedUser(app);
    const t = bearer(owner.accessToken);
    const workspaceId = await createWorkspace(app, owner.accessToken);
    const bob = await joinWorkspace(app, owner, workspaceId, "member");
    const board = (
        await request(app)
            .post(`/workspaces/${workspaceId}/boards`)
            .set(t)
            .send({ title: "Board" })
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
    const card = (
        await request(app)
            .post(`/lists/${todo.id}/cards`)
            .set(t)
            .send({ title: "Write spec" })
            .expect(201)
    ).body.card;
    return { owner, t, bob, b: bearer(bob.accessToken), workspaceId, board, todo, done, card };
}

const activityOf = async (token: Record<string, string>, boardId: string) =>
    (await request(app).get(`/boards/${boardId}/activity`).set(token).expect(200)).body.items as {
        event: { type: string; data: Record<string, unknown> };
    }[];

const notificationsOf = async (token: Record<string, string>) =>
    (await request(app).get("/notifications").set(token).expect(200)).body.items as {
        type: string;
        cardTitle: string;
        excerpt: string | null;
    }[];

const unreadOf = async (token: Record<string, string>) =>
    (await request(app).get("/notifications/unread-count").set(token).expect(200)).body
        .count as number;

// What a retry or duplicate delivery does: process every event AGAIN.
async function processTwice() {
    const rows = await db.select({ id: outboxEvents.id }).from(outboxEvents);
    for (const row of rows) await handleDomainEvent(row.id);
}

describe("activity feed", () => {
    it("records creating a card and moving it to another list, in sentences' raw form", async () => {
        const { t, board, card, done } = await setup();
        await request(app)
            .post(`/cards/${card.id}/move`)
            .set(t)
            .send({ listId: done.id, prevCardId: null })
            .expect(200);

        await flushOutbox();
        const types = (await activityOf(t, board.id)).map((e) => e.event.type);

        expect(types).toContain("card.created");
        expect(types).toContain("card.moved");
        expect(types).toContain("list.created");
    });

    it("does NOT record reordering a card inside its own list", async () => {
        const { t, board, todo } = await setup();
        const second = (
            await request(app)
                .post(`/lists/${todo.id}/cards`)
                .set(t)
                .send({ title: "Second" })
                .expect(201)
        ).body.card;
        await flushOutbox();
        const before = (await activityOf(t, board.id)).length;

        await request(app)
            .post(`/cards/${second.id}/move`)
            .set(t)
            .send({ listId: todo.id, prevCardId: null })
            .expect(200);
        await flushOutbox();

        expect((await activityOf(t, board.id)).length).toBe(before);
    });

    it("keeps the card title after the card is deleted (snapshots)", async () => {
        const { t, board, card } = await setup();
        await request(app).delete(`/cards/${card.id}`).set(t).expect(204);
        await flushOutbox();

        const deleted = (await activityOf(t, board.id)).find(
            (e) => e.event.type === "card.deleted",
        );
        expect(deleted?.event.data.cardTitle).toBe("Write spec");
    });

    it("is idempotent: processing every event twice creates no duplicates", async () => {
        const { t, board } = await setup();
        await flushOutbox();
        const once = (await activityOf(t, board.id)).length;

        await processTwice();

        expect((await activityOf(t, board.id)).length).toBe(once);
    });

    it("only board members can read it", async () => {
        const { board } = await setup();
        const outsider = await signupVerifiedUser(app);
        await request(app)
            .get(`/boards/${board.id}/activity`)
            .set(bearer(outsider.accessToken))
            .expect(404);
    });
});

describe("notifications: assignment", () => {
    it("notifies the assignee but never the person who assigned", async () => {
        const { owner, t, b, bob, card } = await setup();
        await request(app)
            .put(`/cards/${card.id}/assignees`)
            .set(t)
            .send({ userIds: [idOf(bob), idOf(owner)] })
            .expect(200);

        await flushOutbox();

        expect(await unreadOf(b)).toBe(1);
        const [notification] = await notificationsOf(b);
        expect(notification).toMatchObject({ type: "assigned", cardTitle: "Write spec" });
        expect(await unreadOf(t)).toBe(0); // the owner assigned themselves too: no self-notification
    });

    it("does not notify twice when the event is processed again", async () => {
        const { t, b, bob, card } = await setup();
        await request(app)
            .put(`/cards/${card.id}/assignees`)
            .set(t)
            .send({ userIds: [idOf(bob)] })
            .expect(200);

        await flushOutbox();
        await processTwice();

        expect(await unreadOf(b)).toBe(1);
    });
});

describe("notifications: mentions", () => {
    it("notifies a mentioned member, with an excerpt", async () => {
        const { t, b, bob, card } = await setup();
        const body = `Please review ${makeMentionToken(idOf(bob), "Bob")}`;
        await request(app).post(`/cards/${card.id}/comments`).set(t).send({ body }).expect(201);

        await flushOutbox();

        const [notification] = await notificationsOf(b);
        expect(notification).toMatchObject({ type: "mention", cardTitle: "Write spec" });
        expect(notification?.excerpt).toContain("@Bob");
    });

    it("never notifies the author about mentioning themself", async () => {
        const { owner, t, card } = await setup();
        const body = `Note to self ${makeMentionToken(idOf(owner), "Me")}`;
        await request(app).post(`/cards/${card.id}/comments`).set(t).send({ body }).expect(201);

        await flushOutbox();

        expect(await unreadOf(t)).toBe(0);
    });

    it("editing a comment notifies only NEWLY mentioned people", async () => {
        const { owner, t, b, bob, workspaceId, card } = await setup();
        const carol = await joinWorkspace(app, owner, workspaceId, "member");
        const c = bearer(carol.accessToken);

        const created = await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(t)
            .send({ body: `Hi ${makeMentionToken(idOf(bob), "Bob")}` })
            .expect(201);
        await flushOutbox();
        expect(await unreadOf(b)).toBe(1);

        // Edit: keep Bob, add Carol.
        await request(app)
            .patch(`/comments/${created.body.comment.id}`)
            .set(t)
            .send({
                body: `Hi ${makeMentionToken(idOf(bob), "Bob")} and ${makeMentionToken(idOf(carol), "Carol")}`,
            })
            .expect(200);
        await flushOutbox();

        expect(await unreadOf(b)).toBe(1); // Bob is NOT notified a second time
        expect(await unreadOf(c)).toBe(1); // Carol is notified once
    });

    it("does not notify a non-member that was mentioned", async () => {
        const { t, card } = await setup();
        const stranger = await signupVerifiedUser(app);
        await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(t)
            .send({ body: makeMentionToken(idOf(stranger), "Stranger") })
            .expect(201);

        await flushOutbox();

        expect(await unreadOf(bearer(stranger.accessToken))).toBe(0);
    });
});

describe("the bell API", () => {
    it("marks one read, marks all read, and keeps other people's notifications private", async () => {
        const { owner, t, b, bob, workspaceId, card } = await setup();
        const carol = await joinWorkspace(app, owner, workspaceId, "member");
        await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(t)
            .send({ body: `a ${makeMentionToken(idOf(bob), "Bob")}` })
            .expect(201);
        await request(app)
            .post(`/cards/${card.id}/comments`)
            .set(t)
            .send({ body: `b ${makeMentionToken(idOf(bob), "Bob")}` })
            .expect(201);
        await flushOutbox();
        expect(await unreadOf(b)).toBe(2);

        const [first] = (await request(app).get("/notifications").set(b).expect(200)).body
            .items as { id: string }[];
        if (!first) throw new Error("expected a notification");

        // Carol cannot touch Bob's notification: it looks like it does not exist.
        await request(app)
            .post(`/notifications/${first.id}/read`)
            .set(bearer(carol.accessToken))
            .expect(404);

        await request(app).post(`/notifications/${first.id}/read`).set(b).expect(204);
        await request(app).post(`/notifications/${first.id}/read`).set(b).expect(204); // idempotent
        expect(await unreadOf(b)).toBe(1);

        await request(app).post("/notifications/read-all").set(b).expect(204);
        expect(await unreadOf(b)).toBe(0);

        const unreadOnly = await request(app).get("/notifications?unread=true").set(b).expect(200);
        expect(unreadOnly.body.items).toHaveLength(0);
    });

    it("requires login", async () => {
        await request(app).get("/notifications").expect(401);
    });
});
