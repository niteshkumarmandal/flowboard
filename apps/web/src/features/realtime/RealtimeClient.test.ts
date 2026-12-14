import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDS, makeBoard } from "@/test/fixtures";
import { RealtimeClient, type BoardSubscriber, type WebSocketLike } from "./RealtimeClient";

// A fake browser WebSocket we control by hand.
class FakeSocket implements WebSocketLike {
    static instances: FakeSocket[] = [];
    readyState = 0;
    sent: Record<string, unknown>[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onclose: ((event: { code: number }) => void) | null = null;

    constructor(public readonly url: string) {
        FakeSocket.instances.push(this);
    }
    send(data: string): void {
        this.sent.push(JSON.parse(data) as Record<string, unknown>);
    }
    close(): void {
        this.readyState = 3;
        this.onclose?.({ code: 1000 });
    }
    // ---- test helpers ----
    accept(): void {
        this.readyState = 1;
        this.onopen?.();
    }
    receive(message: unknown): void {
        this.onmessage?.({ data: JSON.stringify(message) });
    }
    drop(): void {
        this.readyState = 3;
        this.onclose?.({ code: 1006 });
    }
}

const card = makeBoard().cards[0];
const envelope = (seq: number) => ({
    type: "event",
    envelope: {
        boardId: IDS.board,
        seq,
        actorId: null,
        originClientId: null,
        ts: "2026-01-01T00:00:00.000Z",
        event: { type: "card.updated", card },
    },
});

function makeSubscriber(): BoardSubscriber & { events: number[]; resyncs: number } {
    const subscriber = {
        events: [] as number[],
        resyncs: 0,
        onEvent: (e: { seq: number }) => void subscriber.events.push(e.seq),
        onPresence: () => undefined,
        onResync: () => void (subscriber.resyncs += 1),
    };
    return subscriber;
}

let getTicket: ReturnType<typeof vi.fn<() => Promise<string>>>;

function makeClient(overrides = {}) {
    return new RealtimeClient({
        getTicket,
        buildUrl: (ticket) => `ws://test/ws?ticket=${ticket}`,
        createSocket: (url) => new FakeSocket(url),
        random: () => 0, // no jitter: the first backoff is exactly 250 ms
        ...overrides,
    });
}

// Connect, open the socket and say hello. Returns the socket.
async function connected(client: RealtimeClient): Promise<FakeSocket> {
    client.connect();
    await vi.advanceTimersByTimeAsync(0); // let the ticket promise resolve
    const socket = FakeSocket.instances.at(-1);
    if (!socket) throw new Error("no socket was created");
    socket.accept();
    socket.receive({ type: "hello", connectionId: "c1", instance: "A" });
    return socket;
}

beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.instances = [];
    getTicket = vi.fn().mockResolvedValue("ticket-1");
});
afterEach(() => {
    vi.useRealTimers();
});

describe("RealtimeClient", () => {
    it("connects with a ticket and subscribes; the ack triggers a resync", async () => {
        const client = makeClient();
        const subscriber = makeSubscriber();
        client.subscribeBoard(IDS.board, subscriber);

        const socket = await connected(client);
        expect(socket.url).toBe("ws://test/ws?ticket=ticket-1");
        expect(socket.sent).toContainEqual({ type: "subscribe", boardId: IDS.board });
        expect(client.getStatus()).toBe("open");

        socket.receive({ type: "subscribed", boardId: IDS.board, seq: 10 });
        expect(subscriber.resyncs).toBe(1); // "refetch the board now that we are subscribed"
    });

    it("applies events in order and ignores duplicates", async () => {
        const client = makeClient();
        const subscriber = makeSubscriber();
        client.subscribeBoard(IDS.board, subscriber);
        const socket = await connected(client);
        socket.receive({ type: "subscribed", boardId: IDS.board, seq: 10 });

        socket.receive(envelope(11));
        socket.receive(envelope(11)); // duplicate
        socket.receive(envelope(10)); // old
        socket.receive(envelope(12));

        expect(subscriber.events).toEqual([11, 12]);
        expect(subscriber.resyncs).toBe(1); // only the one from the ack: no gaps happened
    });

    it("detects a GAP in the sequence: asks for a resync and still applies the event", async () => {
        const client = makeClient();
        const subscriber = makeSubscriber();
        client.subscribeBoard(IDS.board, subscriber);
        const socket = await connected(client);
        socket.receive({ type: "subscribed", boardId: IDS.board, seq: 10 });

        socket.receive(envelope(15)); // 11..14 were lost!

        expect(subscriber.resyncs).toBe(2); // ack + gap
        expect(subscriber.events).toEqual([15]);
    });

    it("ignores events for boards it is not confirmed on yet", async () => {
        const client = makeClient();
        const subscriber = makeSubscriber();
        client.subscribeBoard(IDS.board, subscriber);
        const socket = await connected(client);

        socket.receive(envelope(5)); // before "subscribed"

        expect(subscriber.events).toEqual([]);
    });

    it("reconnects with a NEW ticket, resubscribes, and resyncs", async () => {
        getTicket.mockResolvedValueOnce("ticket-1").mockResolvedValueOnce("ticket-2");
        const client = makeClient();
        const subscriber = makeSubscriber();
        client.subscribeBoard(IDS.board, subscriber);
        const first = await connected(client);
        first.receive({ type: "subscribed", boardId: IDS.board, seq: 10 });

        first.drop(); // the connection is lost
        expect(client.getStatus()).toBe("reconnecting");

        await vi.advanceTimersByTimeAsync(300); // past the 250 ms backoff
        const second = FakeSocket.instances.at(-1);
        expect(second).not.toBe(first);
        expect(second?.url).toBe("ws://test/ws?ticket=ticket-2"); // a fresh ticket

        second?.accept();
        expect(second?.sent).toContainEqual({ type: "subscribe", boardId: IDS.board }); // resubscribed
        second?.receive({ type: "subscribed", boardId: IDS.board, seq: 20 });
        expect(subscriber.resyncs).toBe(2); // refetch after the reconnect
    });

    it("drops a connection that stops answering heartbeats, and reconnects", async () => {
        const client = makeClient({ pingIntervalMs: 1000, pongTimeoutMs: 500 });
        client.subscribeBoard(IDS.board, makeSubscriber());
        const socket = await connected(client);

        await vi.advanceTimersByTimeAsync(1000); // ping is sent
        expect(socket.sent).toContainEqual({ type: "ping" });

        await vi.advanceTimersByTimeAsync(600); // no pong: declared dead
        expect(client.getStatus()).toBe("reconnecting");
    });

    it("stays connected while pongs keep arriving", async () => {
        const client = makeClient({ pingIntervalMs: 1000, pongTimeoutMs: 500 });
        client.subscribeBoard(IDS.board, makeSubscriber());
        const socket = await connected(client);

        for (let i = 0; i < 3; i++) {
            await vi.advanceTimersByTimeAsync(1000);
            socket.receive({ type: "pong" });
        }
        expect(client.getStatus()).toBe("open");
    });

    it("does not reconnect after close()", async () => {
        const client = makeClient();
        client.subscribeBoard(IDS.board, makeSubscriber());
        await connected(client);

        client.close();
        await vi.advanceTimersByTimeAsync(60_000);

        expect(client.getStatus()).toBe("closed");
        expect(FakeSocket.instances).toHaveLength(1); // no second socket was ever created
    });

    it("sends unsubscribe when the last watcher leaves", async () => {
        const client = makeClient();
        const stop = client.subscribeBoard(IDS.board, makeSubscriber());
        const socket = await connected(client);

        stop();

        expect(socket.sent).toContainEqual({ type: "unsubscribe", boardId: IDS.board });
    });
});
