// Generates unique IDs for individual browser connections.
import { randomUUID } from "node:crypto";

// IncomingMessage: HTTP request received from the browser.
// Server: existing Node.js HTTP server.
import type { IncomingMessage, Server } from "node:http";

// Duplex: underlying network socket that supports reading and writing.
import type { Duplex } from "node:stream";

// Shared WebSocket protocol definitions.
// ClientMessageSchema validates messages received from browsers.
// WS_PATH defines the WebSocket endpoint.
// ClientMessage and ServerMessage are TypeScript message types.
import {
    ClientMessageSchema,
    WS_PATH,
    type ClientMessage,
    type ServerMessage,
} from "@flowboard/shared";

// WebSocket: an individual WebSocket connection.
// WebSocketServer: manages WebSocket connections.
// RawData: type of raw data received in a WebSocket message.
import { WebSocket, WebSocketServer, type RawData } from "ws";

// Authorization policy: checks whether a role has a particular permission.
import { assertCan } from "../authz/policy";

// Configuration values controlling WebSocket behaviour.
import {
    PRESENCE_REFRESH_MS, // How often to refresh presence.
    WS_MAX_MESSAGE_BYTES, // Maximum incoming message size.
    WS_MAX_SUBSCRIPTIONS, // Maximum boards one connection can watch.
    WS_RATE_LIMIT_MESSAGES, // Maximum messages allowed in a time window.
    WS_RATE_LIMIT_WINDOW_MS, // Duration of the rate-limit window.
    WS_SERVER_PING_MS, // Interval for server heartbeat checks.
} from "../config/constants";

import { env } from "../config/env";
import { logger } from "../lib/logger";

// Reuses the same board-access logic as the REST API.
import { requireBoardAccess } from "../modules/boards/board.access";

// Hub manages local WebSocket connections and Redis subscriptions.
import { Hub, encode, sendTo, type Connection } from "./hub";

// Redis channel and key generators.
import { presenceChannel, seqKey } from "./keys";

// Functions responsible for tracking and publishing board presence.
import {
    addPresence,
    listPresence,
    presenceMember,
    publishPresence,
    refreshPresence,
    removePresence,
} from "./presence";

// Shared Redis command connection and a separate Pub/Sub subscriber.
import { createSubscriber, redis } from "./redis";

// Validates and consumes a one-time WebSocket authentication ticket.
import { consumeWsTicket } from "./tickets";

// ================================================================
// GATEWAY INTERFACE
// ================================================================

// Defines what attachGateway() returns.
// Any object implementing Gateway must provide these two methods.
export interface Gateway {
    close(): Promise<void>; // Gracefully shut down the Gateway.
    connectionCount(): number; // Return the number of active connections.
}

// ================================================================
// REJECT AN HTTP UPGRADE REQUEST
// ================================================================

// A WebSocket connection starts as an HTTP upgrade request.
// If validation fails, reject it before opening a WebSocket.
//
// Parameters:
// socket: underlying network connection.
// status: HTTP status code, e.g. 401, 403, 404.
// reason: HTTP status description.
//
// Return type void: this function does not return a value.
function rejectUpgrade(socket: Duplex, status: number, reason: string): void {
    // Send an ordinary HTTP rejection response.
    socket.write(
        `HTTP/1.1 ${status} ${reason}\r\n` + `Connection: close\r\n` + `Content-Length: 0\r\n\r\n`,
    );

    // Close the underlying network connection.
    socket.destroy();
}

// ================================================================
// ATTACH WEBSOCKET GATEWAY TO THE EXISTING HTTP SERVER
// ================================================================

// server: existing Node.js HTTP server.
// options: optional configuration.
// options.instance: optional identifier for this API server instance.
//
// Returns: an object implementing the Gateway interface.
export function attachGateway(server: Server, options: { instance?: string } = {}): Gateway {
    // Use the supplied instance identifier.
    // If absent, use the API server's port.
    const instance = options.instance ?? String(env.PORT);

    // Extract only the origin from the frontend URL.
    // Example: http://localhost:5173/page -> http://localhost:5173
    const allowedOrigin = new URL(env.APP_URL).origin;

    // Create a WebSocket server without creating another HTTP server.
    // We will manually handle HTTP upgrade requests.
    //
    // maxPayload prevents clients from sending excessively large messages.
    const wss = new WebSocketServer({
        noServer: true,
        maxPayload: WS_MAX_MESSAGE_BYTES,
    });

    // Create the Hub using a dedicated Redis subscriber connection.
    // The Hub receives Redis Pub/Sub messages and forwards them to sockets.
    const hub = new Hub(createSubscriber());

    // Stores all active WebSocket connections on THIS API server.
    // One browser tab represents one connection.
    const connections = new Set<Connection>();

    // Tracks asynchronous cleanup tasks started when sockets close.
    // We wait for these tasks during graceful shutdown.
    const closeTasks = new Set<Promise<void>>();

    // Stores the last presence list published for each board.
    // Key: boardId
    // Value: comma-separated user IDs.
    //
    // Used to avoid broadcasting unchanged presence lists.
    const lastPublishedPresence = new Map<string, string>();

    // ================================================================
    // HELPER FUNCTIONS FOR SENDING MESSAGES
    // ================================================================

    // Encode a server message as JSON and send it to a connection.
    //
    // connection: destination WebSocket connection.
    // message: message matching the shared ServerMessage type.
    const send = (connection: Connection, message: ServerMessage): void => {
        sendTo(connection, encode(message));
    };

    // Send a standard error message to a browser.
    //
    // code: machine-readable error code.
    // message: human-readable explanation.
    // boardId: optional board associated with the error.
    const sendError = (
        connection: Connection,
        code: string,
        message: string,
        boardId?: string,
    ): void =>
        send(connection, {
            type: "error",
            code,
            message,
            boardId,
        });

    // ================================================================
    // PRESENCE ANNOUNCEMENT
    // ================================================================

    // Get the latest presence list, publish it through Redis,
    // and remember what we published.
    //
    // boardId: board whose presence list should be announced.
    async function announcePresence(boardId: string): Promise<void> {
        const userIds = await publishPresence(boardId);

        // Create a comparable string representing the current user list.
        lastPublishedPresence.set(boardId, userIds.join(","));
    }

    // ================================================================
    // 1. WEBSOCKET HANDSHAKE
    // ================================================================

    // Called when a browser requests an HTTP-to-WebSocket upgrade.
    //
    // req: incoming HTTP request containing path, headers and query.
    // socket: underlying network connection.
    // head: any data already read beyond the HTTP request headers.
    async function handleUpgrade(
        req: IncomingMessage,
        socket: Duplex,
        head: Buffer,
    ): Promise<void> {
        try {
            // Parse the requested URL.
            // The second argument provides a base URL for parsing.
            const url = new URL(req.url ?? "/", "http://localhost");

            // Check whether the browser requested the correct WebSocket path.
            if (url.pathname !== WS_PATH) {
                return rejectUpgrade(socket, 404, "Not Found");
            }

            // Verify that the request originated from our frontend.
            // Helps prevent cross-site WebSocket hijacking.
            if (req.headers.origin !== allowedOrigin) {
                return rejectUpgrade(socket, 403, "Forbidden");
            }

            // Extract the one-time authentication ticket from the URL.
            const ticket = url.searchParams.get("ticket");

            // Consume the ticket from Redis.
            // A valid ticket gives us the authenticated userId.
            // Missing or invalid tickets produce null.
            const userId = ticket ? await consumeWsTicket(ticket) : null;

            if (!userId) {
                return rejectUpgrade(socket, 401, "Unauthorized");
            }

            // All checks passed.
            // Upgrade the HTTP connection into a WebSocket connection.
            //
            // The callback receives the newly established WebSocket.
            // We then initialise its connection state.
            wss.handleUpgrade(req, socket, head, (ws) => {
                onConnection(ws, userId);
            });
        } catch (err) {
            // Log unexpected handshake errors.
            logger.error({ err }, "websocket upgrade failed");

            // Reject the connection with an HTTP 500 response.
            rejectUpgrade(socket, 500, "Internal Server Error");
        }
    }

    // Node.js emits "upgrade" when a client requests a WebSocket connection.
    //
    // This wrapper starts the asynchronous handshake handler.
    // void means we intentionally don't await its returned Promise here.
    const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
        void handleUpgrade(req, socket, head);
    };

    // Register our upgrade handler on the existing HTTP server.
    server.on("upgrade", onUpgrade);

    // ================================================================
    // 2. A NEW WEBSOCKET CONNECTION IS CREATED
    // ================================================================

    // Called after the HTTP handshake succeeds.
    //
    // ws: newly established WebSocket.
    // userId: authenticated user obtained from the one-time ticket.
    function onConnection(ws: WebSocket, userId: string): void {
        // Create the state associated with this browser connection.
        const connection: Connection = {
            id: randomUUID(), // Unique ID for this browser connection.
            userId, // Authenticated user.
            ws, // Actual WebSocket object.
            isAlive: true, // Used by server heartbeat checks.
            boards: new Set(), // Boards this connection currently watches.
            queue: Promise.resolve(), // Serialises incoming message handling.
            windowStart: Date.now(), // Start of the rate-limit window.
            windowCount: 0, // Messages received in this window.
        };

        // Register this connection in the API server's active connection Set.
        connections.add(connection);

        // Log the new connection.
        logger.info({ connectionId: connection.id, userId }, "websocket connected");

        // Tell the browser that its connection has been established.
        // Also provide the connection ID and API instance identifier.
        send(connection, {
            type: "hello",
            connectionId: connection.id,
            instance,
        });

        // Browser automatically responds to protocol-level ping frames.
        // When a pong arrives, mark the connection as alive.
        ws.on("pong", () => {
            connection.isAlive = true;
        });

        // Handle messages received from the browser.
        ws.on("message", (raw) => onMessage(connection, raw));

        // Log WebSocket errors.
        ws.on("error", (err) => {
            logger.warn({ err, connectionId: connection.id }, "websocket error");
        });

        // When the socket closes, clean up its subscriptions and presence.
        ws.on("close", () => {
            // Start asynchronous cleanup.
            // finally() removes the task from closeTasks when it finishes.
            const task: Promise<void> = onClose(connection).finally(() => {
                closeTasks.delete(task);
            });

            // Track this cleanup task so shutdown can wait for it.
            closeTasks.add(task);
        });
    }

    // ================================================================
    // 3. RECEIVE AND VALIDATE CLIENT MESSAGES
    // ================================================================

    // Called whenever the browser sends a WebSocket message.
    //
    // connection: which browser connection sent the message.
    // raw: incoming message data before JSON/schema validation.
    function onMessage(connection: Connection, raw: RawData): void {
        // ---------------- RATE LIMITING ----------------

        const now = Date.now();

        // If the current time window has expired, start a new one.
        if (now - connection.windowStart > WS_RATE_LIMIT_WINDOW_MS) {
            connection.windowStart = now;
            connection.windowCount = 0;
        }

        // Count this incoming message.
        connection.windowCount += 1;

        // Too many messages from this connection?
        // Close it with application-defined code 4429.
        if (connection.windowCount > WS_RATE_LIMIT_MESSAGES) {
            connection.ws.close(4429, "Too many messages");
            return;
        }

        // ---------------- JSON VALIDATION ----------------

        let json: unknown;

        try {
            // Convert raw WebSocket data into a string and parse JSON.
            // unknown means we do not trust its structure yet.
            json = JSON.parse(raw.toString());
        } catch {
            // Invalid JSON: close the connection with code 4400.
            connection.ws.close(4400, "Invalid JSON");
            return;
        }

        // ---------------- ZOD SCHEMA VALIDATION ----------------

        // Check whether the parsed JSON matches our client protocol.
        const parsed = ClientMessageSchema.safeParse(json);

        if (!parsed.success) {
            // Valid JSON, but not a recognised client message.
            sendError(connection, "BAD_MESSAGE", "Unrecognised message");
            return;
        }

        // After successful validation, TypeScript knows the message type.
        const message = parsed.data;

        // ---------------- ORDERED MESSAGE PROCESSING ----------------

        // Process messages one at a time, in arrival order.
        //
        // The next handler waits for the previous handler to finish.
        // This prevents asynchronous subscribe/unsubscribe operations
        // from completing in the wrong order.
        connection.queue = connection.queue
            .then(() => handleMessage(connection, message))
            .catch((err: unknown) => {
                // Log unexpected errors from message processing.
                logger.error({ err, connectionId: connection.id }, "websocket handler failed");

                // Return a generic error instead of exposing internal details.
                sendError(connection, "INTERNAL", "Something went wrong");
            });
    }

    // ================================================================
    // ROUTE A VALIDATED CLIENT MESSAGE
    // ================================================================

    // connection: sender of the message.
    // message: validated message matching ClientMessage.
    async function handleMessage(connection: Connection, message: ClientMessage): Promise<void> {
        // Perform the operation based on the message type.
        switch (message.type) {
            // Application-level heartbeat from the browser.
            case "ping":
                send(connection, { type: "pong" });
                return;

            // Browser wants to start watching a board.
            case "subscribe":
                await handleSubscribe(connection, message.boardId);
                return;

            // Browser wants to stop watching a board.
            case "unsubscribe":
                await handleUnsubscribe(connection, message.boardId);
                return;
        }
    }

    // ================================================================
    // SUBSCRIBE TO A BOARD
    // ================================================================

    // connection: browser requesting access.
    // boardId: board the browser wants to watch.
    async function handleSubscribe(connection: Connection, boardId: string): Promise<void> {
        // If already subscribed, simply return the current sequence number.
        // This makes repeated subscribe requests safe.
        if (connection.boards.has(boardId)) {
            const seq = Number((await redis.get(seqKey(boardId))) ?? 0);

            send(connection, {
                type: "subscribed",
                boardId,
                seq,
            });

            return;
        }

        // Enforce the maximum number of boards per connection.
        if (connection.boards.size >= WS_MAX_SUBSCRIPTIONS) {
            sendError(connection, "LIMIT_REACHED", "Too many boards at once", boardId);
            return;
        }

        // ---------------- AUTHORISATION ----------------

        try {
            // Verify that this user belongs to the board's workspace
            // and is allowed to access the board.
            const context = await requireBoardAccess(connection.userId, boardId);

            // Check whether the user's role has board:read permission.
            assertCan(context.role, "board:read");
        } catch {
            // Do not reveal whether the board exists or the user lacks access.
            sendError(connection, "NOT_FOUND", "Board not found", boardId);
            return;
        }

        // Remember that this connection intends to watch the board.
        connection.boards.add(boardId);

        try {
            // Join the local Hub room.
            // If this is the first local watcher, the Hub subscribes to Redis.
            // Wait until Redis confirms the subscription.
            await hub.join(boardId, connection);

            // Record this browser connection in Redis presence.
            await addPresence(boardId, connection.userId, connection.id);

            // The browser might have disconnected while we awaited Redis.
            // If so, undo the subscription and presence registration.
            if (connection.ws.readyState !== WebSocket.OPEN) {
                await leaveBoard(connection, boardId);
                return;
            }

            // Read the current board sequence number AFTER joining the Hub.
            const seq = Number((await redis.get(seqKey(boardId))) ?? 0);

            // Tell the browser that it is subscribed.
            // The sequence number establishes its starting point.
            send(connection, {
                type: "subscribed",
                boardId,
                seq,
            });

            // Broadcast the updated presence list to all board watchers.
            await announcePresence(boardId);
        } catch (err) {
            // Something failed during subscription.
            // Remove the board from this connection's local tracking.
            connection.boards.delete(boardId);

            // Remove the connection from the Hub.
            hub.leave(boardId, connection);

            // Pass the error to the message queue's catch handler.
            throw err;
        }
    }

    // ================================================================
    // UNSUBSCRIBE FROM A BOARD
    // ================================================================

    // connection: browser requesting to stop watching.
    // boardId: board to leave.
    async function handleUnsubscribe(connection: Connection, boardId: string): Promise<void> {
        // Nothing to do if this connection isn't watching the board.
        if (!connection.boards.has(boardId)) return;

        // Remove the connection and update presence.
        await leaveBoard(connection, boardId);

        // Confirm successful unsubscription to the browser.
        send(connection, {
            type: "unsubscribed",
            boardId,
        });
    }

    // ================================================================
    // COMMON BOARD CLEANUP
    // ================================================================

    // Remove one browser connection from one board.
    //
    // Handles three things:
    // 1. Local connection tracking.
    // 2. Hub room membership.
    // 3. Redis presence.
    async function leaveBoard(connection: Connection, boardId: string): Promise<void> {
        // Remove the board from this connection's watched-board Set.
        connection.boards.delete(boardId);

        // Remove the connection from the Hub.
        // Returns true if this was the last local watcher.
        const roomIsGone = hub.leave(boardId, connection);

        // If the room is gone, clear the cached presence signature.
        if (roomIsGone) {
            lastPublishedPresence.delete(boardId);
        }

        // Remove this exact browser connection from Redis presence.
        await removePresence(boardId, connection.userId, connection.id);

        // Publish the new presence list to the remaining watchers.
        await announcePresence(boardId);
    }

    // ================================================================
    // 4. CONNECTION CLOSED
    // ================================================================

    // Called when a WebSocket closes.
    // This can happen because of a closed tab, network loss or shutdown.
    //
    // connection: the connection that has closed.
    async function onClose(connection: Connection): Promise<void> {
        // Remove the connection from the API server's active connections.
        connections.delete(connection);

        logger.info({ connectionId: connection.id }, "websocket closed");

        // A connection can watch multiple boards.
        // Clean up every board it was watching.
        //
        // [...connection.boards] creates a snapshot because leaveBoard()
        // modifies connection.boards while this loop runs.
        for (const boardId of [...connection.boards]) {
            try {
                await leaveBoard(connection, boardId);
            } catch (err) {
                // If Redis cleanup fails, presence TTL eventually removes
                // the stale connection automatically.
                logger.warn({ err, boardId }, "failed to clean up presence");
            }
        }
    }

    // ================================================================
    // 5. BACKGROUND TIMERS
    // ================================================================

    // ---------------- SERVER HEARTBEAT ----------------

    // Periodically check whether browser connections are still alive.
    const pingTimer = setInterval(() => {
        // Check every active connection on this API server.
        for (const connection of connections) {
            // If the previous ping received no pong response,
            // terminate this connection.
            if (!connection.isAlive) {
                connection.ws.terminate();
                continue;
            }

            // Assume the connection is dead until it proves otherwise.
            connection.isAlive = false;

            // Send a WebSocket protocol-level ping.
            // The browser automatically responds with a pong.
            connection.ws.ping();
        }
    }, WS_SERVER_PING_MS);

    // ---------------- PRESENCE REFRESH ----------------

    // Periodically refresh Redis presence for connections
    // that belong to this API server.
    const presenceTimer = setInterval(() => {
        // Run an asynchronous operation without making setInterval async.
        void (async () => {
            // Get every board room managed by this local Hub.
            for (const [boardId, boardConnections] of hub.entries()) {
                try {
                    // Refresh expiry timestamps for all local connections
                    // currently watching this board.
                    await refreshPresence(
                        boardId,
                        boardConnections.map((connection) =>
                            presenceMember(connection.userId, connection.id),
                        ),
                    );

                    // Get the distinct users currently present on the board.
                    const userIds = await listPresence(boardId);

                    // Create a comparable signature of the current user list.
                    const signature = userIds.join(",");

                    // Publish only when the presence list has changed.
                    if (lastPublishedPresence.get(boardId) !== signature) {
                        // Remember the new published list.
                        lastPublishedPresence.set(boardId, signature);

                        // Broadcast the updated presence list through Redis.
                        await redis.publish(presenceChannel(boardId), JSON.stringify({ userIds }));
                    }
                } catch (err) {
                    // A failed refresh should not crash the Gateway.
                    logger.warn({ err, boardId }, "presence refresh failed");
                }
            }
        })();
    }, PRESENCE_REFRESH_MS);

    // Allow Node.js to exit naturally if only these timers remain.
    // The timers won't keep the process alive by themselves.
    pingTimer.unref();
    presenceTimer.unref();

    // ================================================================
    // 6. GRACEFUL SHUTDOWN
    // ================================================================

    // Return the public Gateway interface.
    return {
        // Number of currently active WebSocket connections.
        connectionCount: () => connections.size,

        // Stop the Gateway safely.
        async close(): Promise<void> {
            // Stop both background timers.
            clearInterval(pingTimer);
            clearInterval(presenceTimer);

            // Stop accepting new WebSocket upgrade requests.
            server.off("upgrade", onUpgrade);

            // Close every active connection.
            // Code 1001 means the server is going away.
            // Browsers can reconnect to another API server.
            for (const connection of connections) {
                connection.ws.close(1001, "Server shutting down");
            }

            // Give browsers up to 1.5 seconds to acknowledge closure
            // and allow the socket close handlers to perform cleanup.
            const deadline = Date.now() + 1500;

            while (connections.size > 0 && Date.now() < deadline) {
                // Wait 20 milliseconds before checking again.
                await new Promise((resolve) => setTimeout(resolve, 20));
            }

            // Wait for all tracked cleanup tasks to settle.
            // allSettled() waits even if some tasks fail.
            await Promise.allSettled([...closeTasks]);

            // Close the WebSocket server.
            wss.close();

            // Shut down the Hub and its Redis subscriber connection.
            await hub.close();
        },
    };
}
