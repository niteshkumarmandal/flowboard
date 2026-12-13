import type { BoardEnvelopeDraft, ServerMessage } from "@flowboard/shared";
import type { Redis } from "ioredis";
import { WebSocket } from "ws";
import { logger } from "../lib/logger";
import { eventChannel, presenceChannel } from "./keys";

// One connected browser tab.
export interface Connection {
    id: string; // random per connection
    userId: string;
    ws: WebSocket;
    isAlive: boolean; // for the server's ping/pong liveness check
    boards: Set<string>; // boards this connection watches
    queue: Promise<void>; // messages from this client are handled ONE AT A TIME, in order
    windowStart: number; // simple per-connection rate limit
    windowCount: number;
}

// A socket whose outgoing buffer is bigger than this is not reading: cut it off.
const MAX_BUFFERED_BYTES = 1_000_000;

export const encode = (message: ServerMessage): string => JSON.stringify(message);

// Send an already-encoded string to one connection (with backpressure protection).
export function sendTo(connection: Connection, payload: string): void {
    const { ws } = connection;
    if (ws.readyState !== WebSocket.OPEN) return;

    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        logger.warn({ connectionId: connection.id }, "terminating slow websocket consumer");
        ws.terminate();
        return;
    }
    ws.send(payload);
}

interface Room {
    connections: Set<Connection>;
    ready: Promise<void>; // resolves when Redis confirmed our SUBSCRIBE
}

// "rt:board:<uuid>:events" -> { boardId, kind: "events" }
const CHANNEL_PATTERN = /^rt:board:([0-9a-f-]{36}):(events|presence)$/;

export class Hub {
    private readonly rooms = new Map<string, Room>();
    private seenReady = false;

    constructor(private readonly subscriber: Redis) {
        subscriber.on("message", (channel: string, message: string) =>
            this.onRedisMessage(channel, message),
        );

        // "ready" fires on the first connection AND after every reconnection.
        subscriber.on("ready", () => {
            if (this.seenReady) this.resyncAll(); // we were disconnected: events may have been lost
            this.seenReady = true;
        });
    }

    // Add a connection to a board's room. Resolves once Redis is definitely delivering to us.
    async join(boardId: string, connection: Connection): Promise<void> {
        let room = this.rooms.get(boardId);

        if (!room) {
            // First local watcher: create the room and subscribe to Redis.
            const created: Room = { connections: new Set(), ready: Promise.resolve() };
            created.ready = this.subscriber
                .subscribe(eventChannel(boardId), presenceChannel(boardId))
                .then(() => undefined);
            this.rooms.set(boardId, created);
            room = created;
        }

        room.connections.add(connection);

        try {
            await room.ready; // everyone waits for the SAME subscription to be confirmed
        } catch (error) {
            room.connections.delete(connection);
            if (room.connections.size === 0) this.rooms.delete(boardId);
            throw error;
        }
    }

    // Remove a connection. Returns true if the room is now gone.
    leave(boardId: string, connection: Connection): boolean {
        const room = this.rooms.get(boardId);
        if (!room) return true;

        room.connections.delete(connection);
        if (room.connections.size > 0) return false; // others still watch: keep the subscription

        this.rooms.delete(boardId); // the last one left: stop listening to Redis for this board
        void this.subscriber
            .unsubscribe(eventChannel(boardId), presenceChannel(boardId))
            .catch(() => undefined);
        return true;
    }

    // Snapshot of the rooms (used by the presence refresh timer).
    entries(): [string, Connection[]][] {
        return [...this.rooms].map(([boardId, room]) => [boardId, [...room.connections]]);
    }

    async close(): Promise<void> {
        try {
            await this.subscriber.quit();
        } catch {
            this.subscriber.disconnect();
        }
    }

    // ---------------- private ----------------

    private onRedisMessage(channel: string, message: string): void {
        try {
            const match = CHANNEL_PATTERN.exec(channel);
            const boardId = match?.[1];
            const kind = match?.[2];
            if (!boardId || !kind) return;

            const room = this.rooms.get(boardId);
            if (!room) return; // nobody local is watching (a late message after the last leave)

            let payload: string;
            if (kind === "events") {
                // "41|{json}": the part before the FIRST "|" is the sequence number.
                const separator = message.indexOf("|");
                const seq = Number(message.slice(0, separator));
                const draft = JSON.parse(message.slice(separator + 1)) as BoardEnvelopeDraft;
                payload = encode({ type: "event", envelope: { ...draft, seq } });
            } else {
                const { userIds } = JSON.parse(message) as { userIds: string[] };
                payload = encode({ type: "presence", boardId, userIds });
            }

            // Encoded ONCE, sent to every local watcher.
            for (const connection of room.connections) sendTo(connection, payload);
        } catch (err) {
            logger.error({ err, channel }, "failed to handle a redis message");
        }
    }

    // After a Redis reconnect: tell every watcher to refetch what they watch.
    private resyncAll(): void {
        logger.warn("redis subscriber reconnected: asking all clients to resync");
        for (const [boardId, room] of this.rooms) {
            const payload = encode({ type: "resync", boardId });
            for (const connection of room.connections) sendTo(connection, payload);
        }
    }
}
