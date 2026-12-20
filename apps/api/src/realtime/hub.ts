import type { BoardEnvelopeDraft, NotificationSummary, ServerMessage } from "@flowboard/shared";
import type { Redis } from "ioredis";
import { WebSocket } from "ws";
import { logger } from "../lib/logger";
import { eventChannel, presenceChannel, userChannel } from "./keys";

export interface Connection {
    id: string;
    userId: string;
    ws: WebSocket;
    isAlive: boolean;
    boards: Set<string>;
    queue: Promise<void>;
    windowStart: number;
    windowCount: number;
}

const MAX_BUFFERED_BYTES = 1_000_000;

export const encode = (message: ServerMessage): string => JSON.stringify(message);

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
    ready: Promise<void>;
}

const BOARD_CHANNEL = /^rt:board:([0-9a-f-]{36}):(events|presence)$/;
const USER_CHANNEL = /^rt:user:([0-9a-f-]{36}):notifications$/;

export class Hub {
    private readonly boardRooms = new Map<string, Room>();
    private readonly userRooms = new Map<string, Room>();
    private seenReady = false;

    constructor(private readonly subscriber: Redis) {
        subscriber.on("message", (channel: string, message: string) =>
            this.onRedisMessage(channel, message),
        );
        subscriber.on("ready", () => {
            if (this.seenReady) this.resyncAll();
            this.seenReady = true;
        });
    }

    // ---------- board rooms (Phase 5) ----------
    join(boardId: string, connection: Connection): Promise<void> {
        return this.joinRoom(
            this.boardRooms,
            boardId,
            [eventChannel(boardId), presenceChannel(boardId)],
            connection,
        );
    }

    leave(boardId: string, connection: Connection): boolean {
        return this.leaveRoom(
            this.boardRooms,
            boardId,
            [eventChannel(boardId), presenceChannel(boardId)],
            connection,
        );
    }

    // ---------- user rooms (Phase 6): one per user, joined automatically ----------
    joinUser(userId: string, connection: Connection): Promise<void> {
        return this.joinRoom(this.userRooms, userId, [userChannel(userId)], connection);
    }

    leaveUser(userId: string, connection: Connection): boolean {
        return this.leaveRoom(this.userRooms, userId, [userChannel(userId)], connection);
    }

    entries(): [string, Connection[]][] {
        return [...this.boardRooms].map(([boardId, room]) => [boardId, [...room.connections]]);
    }

    async close(): Promise<void> {
        try {
            await this.subscriber.quit();
        } catch {
            this.subscriber.disconnect();
        }
    }

    // ---------------- private ----------------

    // The shared "first watcher subscribes, everyone waits for it" logic.
    private async joinRoom(
        rooms: Map<string, Room>,
        key: string,
        channels: string[],
        connection: Connection,
    ): Promise<void> {
        let room = rooms.get(key);

        if (!room) {
            const created: Room = { connections: new Set(), ready: Promise.resolve() };
            created.ready = this.subscriber.subscribe(...channels).then(() => undefined);
            rooms.set(key, created);
            room = created;
        }

        room.connections.add(connection);

        try {
            await room.ready;
        } catch (error) {
            room.connections.delete(connection);
            if (room.connections.size === 0) rooms.delete(key);
            throw error;
        }
    }

    private leaveRoom(
        rooms: Map<string, Room>,
        key: string,
        channels: string[],
        connection: Connection,
    ): boolean {
        const room = rooms.get(key);
        if (!room) return true;

        room.connections.delete(connection);
        if (room.connections.size > 0) return false;

        rooms.delete(key);
        void this.subscriber.unsubscribe(...channels).catch(() => undefined);
        return true;
    }

    private onRedisMessage(channel: string, message: string): void {
        try {
            // A user's personal notification channel.
            const userMatch = USER_CHANNEL.exec(channel);
            if (userMatch?.[1]) {
                const room = this.userRooms.get(userMatch[1]);
                if (!room) return;
                const payload = encode({
                    type: "notification",
                    notification: JSON.parse(message) as NotificationSummary,
                });
                for (const connection of room.connections) sendTo(connection, payload);
                return;
            }

            // A board's events or presence.
            const boardMatch = BOARD_CHANNEL.exec(channel);
            const boardId = boardMatch?.[1];
            const kind = boardMatch?.[2];
            if (!boardId || !kind) return;

            const room = this.boardRooms.get(boardId);
            if (!room) return;

            let payload: string;
            if (kind === "events") {
                const separator = message.indexOf("|");
                const seq = Number(message.slice(0, separator));
                const draft = JSON.parse(message.slice(separator + 1)) as BoardEnvelopeDraft;
                payload = encode({ type: "event", envelope: { ...draft, seq } });
            } else {
                const { userIds } = JSON.parse(message) as { userIds: string[] };
                payload = encode({ type: "presence", boardId, userIds });
            }
            for (const connection of room.connections) sendTo(connection, payload);
        } catch (err) {
            logger.error({ err, channel }, "failed to handle a redis message");
        }
    }

    // After a Redis reconnect: messages may have been lost. Tell everyone to refetch.
    private resyncAll(): void {
        logger.warn("redis subscriber reconnected: asking all clients to resync");
        for (const [boardId, room] of this.boardRooms) {
            const payload = encode({ type: "resync", boardId });
            for (const connection of room.connections) sendTo(connection, payload);
        }
        const notificationsPayload = encode({ type: "notifications.resync" });
        for (const room of this.userRooms.values()) {
            for (const connection of room.connections) sendTo(connection, notificationsPayload);
        }
    }
}
