import { ServerMessageSchema, type BoardEnvelope, type ClientMessage } from "@flowboard/shared";
import { isApiError } from "@/lib/http";
import type { NotificationSummary } from "@flowboard/shared";

export type ConnectionStatus = "idle" | "connecting" | "open" | "reconnecting" | "closed";

// What a component gives us to be told about a board.
export interface BoardSubscriber {
    onEvent(envelope: BoardEnvelope): void; // a change happened
    onPresence(userIds: string[]): void; // who is watching changed
    onResync(): void; // "you may have missed something (or just subscribed): refetch the board"
}

// The tiny part of the browser WebSocket we use (so tests can fake it).
export interface WebSocketLike {
    readyState: number;
    send(data: string): void;
    close(code?: number): void;
    onopen: (() => void) | null;
    onmessage: ((event: { data: unknown }) => void) | null;
    onclose: ((event: { code: number }) => void) | null;
}

export interface RealtimeClientOptions {
    getTicket: () => Promise<string>; // asks the REST API for a one-time ticket
    buildUrl: (ticket: string) => string; // ws://host/api/ws?ticket=...
    createSocket?: (url: string) => WebSocketLike;
    random?: () => number; // injectable so tests are deterministic
    pingIntervalMs?: number;
    pongTimeoutMs?: number;
}

interface BoardSubscription {
    subscribers: Set<BoardSubscriber>;
    lastSeq: number | null; // null = not confirmed by the server yet
}

const OPEN = 1; // WebSocket.OPEN

export class RealtimeClient {
    private status: ConnectionStatus = "idle";
    private socket: WebSocketLike | null = null;
    private attempt = 0; // consecutive failed connection attempts
    private closedByUser = false;
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    private pingTimer: ReturnType<typeof setInterval> | null = null;
    private pongTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly subscriptions = new Map<string, BoardSubscription>();
    private readonly statusListeners = new Set<() => void>();
    private readonly notificationListeners = new Set<(notification: NotificationSummary) => void>();
    private readonly notificationResyncListeners = new Set<() => void>();

    constructor(private readonly options: RealtimeClientOptions) {}

    // ---------------- status (for useSyncExternalStore) ----------------
    getStatus = (): ConnectionStatus => this.status;

    onStatusChange = (listener: () => void): (() => void) => {
        this.statusListeners.add(listener);
        return () => {
            this.statusListeners.delete(listener);
        };
    };

    // A live notification arrived.
    onNotification = (listener: (notification: NotificationSummary) => void): (() => void) => {
        this.notificationListeners.add(listener);
        return () => {
            this.notificationListeners.delete(listener);
        };
    };

    // "You may have missed notifications: refetch."
    onNotificationsResync = (listener: () => void): (() => void) => {
        this.notificationResyncListeners.add(listener);
        return () => {
            this.notificationResyncListeners.delete(listener);
        };
    };

    private setStatus(next: ConnectionStatus): void {
        if (this.status === next) return;
        this.status = next;
        for (const listener of this.statusListeners) listener();
    }

    // ---------------- public API ----------------
    connect(): void {
        if (
            this.status === "connecting" ||
            this.status === "open" ||
            this.status === "reconnecting"
        )
            return;
        this.closedByUser = false;
        void this.open();
    }

    // Close for good (logout). No reconnect.
    close(): void {
        this.closedByUser = true;
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
        this.stopHeartbeat();

        const socket = this.socket;
        this.socket = null; // late events from it will be ignored
        if (socket) {
            socket.onopen = socket.onmessage = socket.onclose = null;
            socket.close(1000);
        }
        this.setStatus("closed");
    }

    // The network came back or the tab became visible: do not wait for the backoff timer.
    reconnectNow(): void {
        if (this.status === "reconnecting" && this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
            void this.open();
        } else if (this.status === "open") {
            this.sendPing(); // check the connection is really alive (a dead one is dropped on timeout)
        }
    }

    // Watch a board. Returns the function that stops watching.
    subscribeBoard(boardId: string, subscriber: BoardSubscriber): () => void {
        let subscription = this.subscriptions.get(boardId);
        if (!subscription) {
            subscription = { subscribers: new Set(), lastSeq: null };
            this.subscriptions.set(boardId, subscription);
            this.sendIfOpen({ type: "subscribe", boardId }); // first watcher: tell the server
        }
        subscription.subscribers.add(subscriber);

        return () => {
            const current = this.subscriptions.get(boardId);
            if (!current) return;
            current.subscribers.delete(subscriber);
            if (current.subscribers.size === 0) {
                this.subscriptions.delete(boardId); // last watcher left: tell the server
                this.sendIfOpen({ type: "unsubscribe", boardId });
            }
        };
    }

    // ---------------- connecting ----------------
    private async open(): Promise<void> {
        this.setStatus(this.attempt === 0 ? "connecting" : "reconnecting");

        let ticket: string;
        try {
            ticket = await this.options.getTicket(); // a FRESH one-time ticket every attempt
        } catch (error) {
            if (isApiError(error) && error.status === 401) {
                this.setStatus("closed"); // the login session is over: stop trying
                return;
            }
            this.scheduleReconnect(); // offline or server trouble: try again later
            return;
        }
        if (this.closedByUser) return;

        const createSocket =
            this.options.createSocket ??
            ((url: string) => new WebSocket(url) as unknown as WebSocketLike);
        const socket = createSocket(this.options.buildUrl(ticket));
        this.socket = socket;

        socket.onopen = () => {
            if (this.socket !== socket) return;
            this.setStatus("open");
            this.startHeartbeat();
            // (Re)subscribe to everything we watch. Each ack will trigger a resync.
            for (const [boardId, subscription] of this.subscriptions) {
                subscription.lastSeq = null;
                this.sendIfOpen({ type: "subscribe", boardId });
            }
        };

        socket.onmessage = (event) => {
            if (this.socket !== socket || typeof event.data !== "string") return;
            this.handleMessage(event.data);
        };

        socket.onclose = () => this.handleDisconnect(socket);
    }

    private handleDisconnect(socket: WebSocketLike): void {
        if (this.socket !== socket) return; // an old socket: ignore
        this.socket = null;
        this.stopHeartbeat();
        for (const subscription of this.subscriptions.values()) subscription.lastSeq = null;

        if (this.closedByUser) {
            this.setStatus("closed");
            return;
        }
        this.scheduleReconnect();
    }

    // Exponential backoff with "equal jitter": half fixed, half random.
    private backoffMs(attempt: number): number {
        const random = this.options.random ?? Math.random;
        const cap = Math.min(30_000, 500 * 2 ** attempt);
        return cap / 2 + (random() * cap) / 2;
    }

    private scheduleReconnect(): void {
        this.setStatus("reconnecting");
        const delay = this.backoffMs(this.attempt);
        this.attempt += 1;
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            void this.open();
        }, delay);
    }

    // ---------------- heartbeat ----------------
    private startHeartbeat(): void {
        this.stopHeartbeat();
        this.pingTimer = setInterval(() => this.sendPing(), this.options.pingIntervalMs ?? 25_000);
    }

    private stopHeartbeat(): void {
        if (this.pingTimer) clearInterval(this.pingTimer);
        if (this.pongTimer) clearTimeout(this.pongTimer);
        this.pingTimer = null;
        this.pongTimer = null;
    }

    private sendPing(): void {
        if (this.pongTimer) return; // already waiting for an answer
        if (!this.sendIfOpen({ type: "ping" })) return;

        this.pongTimer = setTimeout(() => {
            this.pongTimer = null;
            // No answer: the connection is dead even if the browser has not noticed.
            const socket = this.socket;
            if (!socket) return;
            socket.onopen = socket.onmessage = socket.onclose = null;
            try {
                socket.close();
            } catch {
                // already closed
            }
            this.handleDisconnect(socket);
        }, this.options.pongTimeoutMs ?? 10_000);
    }

    // ---------------- messages ----------------
    private sendIfOpen(message: ClientMessage): boolean {
        const socket = this.socket;
        if (!socket || socket.readyState !== OPEN) return false;
        socket.send(JSON.stringify(message));
        return true;
    }

    private handleMessage(data: string): void {
        let json: unknown;
        try {
            json = JSON.parse(data);
        } catch {
            return;
        }
        const parsed = ServerMessageSchema.safeParse(json);
        if (!parsed.success) {
            console.warn("Unrecognised realtime message", parsed.error.issues);
            return;
        }
        const message = parsed.data;

        switch (message.type) {
            case "hello":
                this.attempt = 0; // a healthy connection: reset the backoff
                return;

            case "pong":
                if (this.pongTimer) clearTimeout(this.pongTimer);
                this.pongTimer = null;
                return;

            case "subscribed": {
                const subscription = this.subscriptions.get(message.boardId);
                if (!subscription) return;
                subscription.lastSeq = message.seq;
                // We are subscribed NOW. Anything before this is in a fresh snapshot, so fetch one.
                this.notify(subscription, (s) => s.onResync());
                return;
            }

            case "event": {
                const { envelope } = message;
                const subscription = this.subscriptions.get(envelope.boardId);
                if (!subscription || subscription.lastSeq === null) return; // not confirmed yet

                if (envelope.seq <= subscription.lastSeq) return; // duplicate or old: ignore

                const gap = envelope.seq > subscription.lastSeq + 1;
                subscription.lastSeq = envelope.seq;
                if (gap) this.notify(subscription, (s) => s.onResync()); // we missed events: refetch
                this.notify(subscription, (s) => s.onEvent(envelope)); // and still apply this one
                return;
            }

            case "presence": {
                const subscription = this.subscriptions.get(message.boardId);
                if (subscription) this.notify(subscription, (s) => s.onPresence(message.userIds));
                return;
            }

            case "resync": {
                const subscription = this.subscriptions.get(message.boardId);
                if (subscription) this.notify(subscription, (s) => s.onResync());
                return;
            }

            case "error":
                console.warn("Realtime error", message.code, message.message);
                return;

            case "unsubscribed":
                return;

            case "notification":
                for (const listener of this.notificationListeners) {
                    listener(message.notification);
                }
                return;

            case "notifications.resync":
                for (const listener of this.notificationResyncListeners) {
                    listener();
                }
                return;
        }
    }

    // Call every subscriber; one failing subscriber must not break the others.
    private notify(
        subscription: BoardSubscription,
        call: (subscriber: BoardSubscriber) => void,
    ): void {
        for (const subscriber of subscription.subscribers) {
            try {
                call(subscriber);
            } catch (err) {
                console.error("Realtime subscriber threw", err);
            }
        }
    }
}
