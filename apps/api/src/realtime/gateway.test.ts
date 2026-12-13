import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WS_PATH, type ServerMessage } from "@flowboard/shared";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { createApp } from "../app";
import { pool } from "../db/client";
import { sendMail } from "../lib/mailer";
import {
    bearer,
    createWorkspace,
    joinWorkspace,
    resetDb,
    signupVerifiedUser,
} from "../test/helpers";
import { attachGateway, type Gateway } from "./gateway";
import { redis } from "./redis";
import { issueWsTicket } from "./tickets";

// ============================================================
// 1. MOCK EXTERNAL DEPENDENCY
// ============================================================

// We don't want tests to send real emails.
//
// vi.mock() replaces the mailer module with a fake implementation.
// sendMail becomes a mock function that resolves successfully.
//
// Everything else (PostgreSQL, Redis, HTTP, WebSocket) remains real.
vi.mock("../lib/mailer", () => ({
    sendMail: vi.fn().mockResolvedValue(undefined),
}));

// The WebSocket gateway checks the request Origin against APP_URL.
//
// This value must match the APP_URL configured in vitest.config.ts.
const ORIGIN = "http://localhost:5173";

// ============================================================
// 2. TEST SERVER TYPES
// ============================================================

// This interface describes the object returned by startServer().
//
// app: Express application, useful for making REST API requests.
// url: WebSocket URL that clients use to connect.
// close: Function that gracefully shuts down this test server.
interface TestServer {
    app: ReturnType<typeof createApp>;
    url: string;
    close: () => Promise<void>;
}

// ============================================================
// 3. START A REAL HTTP SERVER + WEBSOCKET GATEWAY
// ============================================================

/**
 * Starts a real HTTP server with the WebSocket gateway attached.
 *
 * @param instance
 *   Identifier for this server instance, such as "A" or "B".
 *   Useful for distinguishing multiple API servers in tests.
 *
 * @returns
 *   A TestServer object containing:
 *   - Express app
 *   - WebSocket URL
 *   - Graceful shutdown function
 */
async function startServer(instance: string): Promise<TestServer> {
    // Create the Express application.
    // This provides the normal REST API routes and middleware.
    const app = createApp();

    // Create an actual Node.js HTTP server using the Express app.
    //
    // We need the underlying HTTP server because WebSocket connections
    // begin as HTTP requests and then upgrade to the WebSocket protocol.
    const server: Server = createServer(app);

    // Attach our WebSocket gateway to this HTTP server.
    //
    // The gateway handles WebSocket upgrades and manages connections.
    // instance identifies which API server is running.
    const gateway: Gateway = attachGateway(server, { instance });

    // Start listening for HTTP and WebSocket connections.
    //
    // Port 0 means:
    // "Operating system, choose any currently available port."
    //
    // Promise is used because server.listen() is asynchronous.
    // We resolve only after the server starts listening.
    await new Promise<void>((resolve) => server.listen(0, resolve));

    // Get the actual port assigned by the operating system.
    //
    // server.address() returns AddressInfo when listening on a TCP port.
    // The type assertion tells TypeScript which shape we expect.
    const port = (server.address() as AddressInfo).port;

    // Return everything the tests need to interact with this server.
    return {
        app,

        // Construct the WebSocket URL.
        // Example: ws://localhost:49152/ws
        url: `ws://localhost:${port}${WS_PATH}`,

        // Gracefully shut down the gateway and HTTP server.
        close: async () => {
            // First close WebSocket resources:
            // connections, timers, Redis subscriber, etc.
            await gateway.close();

            // Then close the HTTP server.
            //
            // server.close() stops accepting new connections and invokes
            // the callback when the server has closed.
            await new Promise<void>((resolve) => server.close(() => resolve()));
        },
    };
}

// ============================================================
// 4. TEST WEBSOCKET CLIENT TYPES
// ============================================================

// This interface describes the helper object returned by openSocket().
//
// ws: The actual WebSocket client.
// messages: Every message received from the server.
// waitFor: Helper to wait until a particular message arrives.
interface TestSocket {
    ws: WebSocket;
    messages: ServerMessage[];

    // predicate: Function that checks whether a received message
    // is the message we are waiting for.
    //
    // timeoutMs: Maximum time to wait, defaulting to 3000 ms.
    //
    // Returns the matching server message.
    waitFor: (
        predicate: (message: ServerMessage) => boolean,
        timeoutMs?: number,
    ) => Promise<ServerMessage>;
}

// ============================================================
// 5. OPEN A REAL WEBSOCKET CONNECTION
// ============================================================

/**
 * Opens a real WebSocket connection to the test server.
 *
 * @param url
 *   WebSocket server URL, such as ws://localhost:49152/ws.
 *
 * @param ticket
 *   One-time authentication ticket obtained from issueWsTicket()
 *   or the REST ticket endpoint.
 *
 * @param origin
 *   Origin header sent during the WebSocket handshake.
 *   Defaults to our frontend origin.
 *
 * @returns
 *   TestSocket containing the connected WebSocket,
 *   received messages, and waitFor() helper.
 */
async function openSocket(
    url: string,
    ticket: string,
    origin: string = ORIGIN,
): Promise<TestSocket> {
    // Create an actual WebSocket client.
    //
    // Ticket is passed as a query parameter because the gateway
    // expects it during the HTTP-to-WebSocket upgrade.
    //
    // origin is sent as the HTTP Origin header.
    const ws = new WebSocket(`${url}?ticket=${ticket}`, { origin });

    // Store every message received from the server.
    //
    // Why an array?
    // Tests may need to inspect messages received earlier,
    // not just the latest message.
    const messages: ServerMessage[] = [];

    // Listen for incoming WebSocket messages.
    ws.on("message", (raw) => {
        // raw is the incoming message data.
        // Convert it to a string, parse JSON, and store it.
        //
        // ServerMessage is a TypeScript type describing valid
        // messages that the server can send.
        messages.push(JSON.parse(raw.toString()) as ServerMessage);
    });

    // Wait until the WebSocket connection is established.
    //
    // "open" means the WebSocket handshake succeeded.
    //
    // "unexpected-response" happens when the server rejects
    // the HTTP upgrade, for example with HTTP 401 or 403.
    //
    // "error" handles connection-level errors.
    await new Promise<void>((resolve, reject) => {
        ws.once("open", () => resolve());

        ws.once("unexpected-response", (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));

        ws.once("error", reject);
    });

    // ==========================================================
    // 6. WAIT FOR A PARTICULAR SERVER MESSAGE
    // ==========================================================

    /**
     * Waits until a message matching the supplied predicate arrives.
     *
     * @param predicate
     *   A function receiving a ServerMessage.
     *   It returns true when that message is the one we want.
     *
     *   Example:
     *   (m) => m.type === "hello"
     *
     * @param timeoutMs
     *   Maximum waiting time in milliseconds.
     *   Defaults to 3000 ms.
     *
     * @returns
     *   The first matching message found in messages[].
     *
     * @throws
     *   If no matching message arrives before the deadline.
     */
    const waitFor = async (
        predicate: (m: ServerMessage) => boolean,
        timeoutMs = 3000,
    ): Promise<ServerMessage> => {
        // Calculate the absolute deadline.
        //
        // Example:
        // Current time = 10000 ms
        // timeoutMs = 3000 ms
        // deadline = 13000 ms
        //
        // We stop waiting when Date.now() reaches this value.
        const deadline = Date.now() + timeoutMs;

        // Keep checking until the deadline is reached.
        while (Date.now() < deadline) {
            // Search the messages array for the first message
            // for which predicate(message) returns true.
            const found = messages.find(predicate);

            // If a matching message exists, return it immediately.
            if (found) return found;

            // No matching message yet.
            //
            // Wait 10 milliseconds before checking again.
            //
            // This avoids continuously checking the array without
            // giving the event loop time to process incoming messages.
            await new Promise((resolve) => setTimeout(resolve, 10));
        }

        // If we reach here, the expected message never arrived.
        //
        // Include received message types to make test failures
        // easier to understand.
        throw new Error(`Timed out. Received: ${JSON.stringify(messages.map((m) => m.type))}`);
    };

    // Return the connected socket and its helper functions.
    return { ws, messages, waitFor };
}

// ============================================================
// 7. SCENARIO HELPERS
// ============================================================

/**
 * Creates a verified user using the test helper.
 *
 * @returns The created user's test data.
 *
 * Note: This helper is defined separately for convenience.
 */
// async function setupBoard() {
//   const owner = await signupVerifiedUser(createApp());
//   return owner;
// }

// Keep track of all sockets opened by tests.
//
// Why?
// We must close them after each test to avoid leaking connections.
const sockets: TestSocket[] = [];

// Keep track of all test servers.
//
// Why?
// Each test may start one or multiple servers.
// We must shut them down after the test finishes.
const servers: TestServer[] = [];

/**
 * Registers a WebSocket client for automatic cleanup.
 *
 * @param socket The TestSocket returned by openSocket().
 *
 * @returns The same socket, allowing convenient usage:
 * const socket = track(await openSocket(...));
 */
const track = (socket: TestSocket): TestSocket => {
    sockets.push(socket);
    return socket;
};

// ============================================================
// 8. BEFORE EACH TEST
// ============================================================

// beforeEach runs before every individual test.
//
// This gives every test a clean database and Redis state.
beforeEach(async () => {
    // Reset database records.
    await resetDb();

    // Delete all keys from the currently selected Redis database.
    //
    // This prevents old tickets, presence entries, sequences,
    // and other data from affecting the next test.
    //
    // Note: This is safe only because tests use an isolated
    // test Redis database.
    await redis.flushdb();

    // Clear previous email mock call history.
    // The mock implementation itself remains in place.
    vi.mocked(sendMail).mockClear();
});

// ============================================================
// 9. AFTER EACH TEST
// ============================================================

// afterEach runs after every individual test.
//
// We clean up all resources created during the test.
afterEach(async () => {
    // splice(0) removes every element from sockets[]
    // and returns the removed elements.
    //
    // We terminate each WebSocket connection.
    //
    // terminate() immediately destroys the connection.
    for (const socket of sockets.splice(0)) {
        socket.ws.terminate();
    }

    // Shut down every server created during this test.
    //
    // Each server.close() also closes its gateway.
    for (const server of servers.splice(0)) {
        await server.close();
    }
});

// ============================================================
// 10. CREATE A BOARD WITH A LIST
// ============================================================

/**
 * Creates the test data required by many test scenarios.
 *
 * Everything is created through the REST API of the supplied server.
 *
 * @param server
 *   TestServer whose Express application will receive the REST requests.
 *
 * @returns
 *   Owner, authentication token, workspace, board, list, and user ID.
 */
async function createBoardWithList(server: TestServer) {
    // Create a verified owner account.
    const owner = await signupVerifiedUser(server.app);

    // Convert the access token into an Authorization header.
    //
    // Example:
    // Authorization: Bearer eyJ...
    const token = bearer(owner.accessToken);

    // Create a workspace using the REST API.
    const workspaceId = await createWorkspace(server.app, owner.accessToken);

    // Create a board inside that workspace.
    //
    // request(server.app) uses Supertest to make HTTP requests
    // against the Express application.
    //
    // expect(201) verifies that the API returned HTTP 201 Created.
    //
    // .body.board extracts the board object from the response.
    const board = (
        await request(server.app)
            .post(`/workspaces/${workspaceId}/boards`)
            .set(token)
            .send({ title: "B" })
            .expect(201)
    ).body.board;

    // Create a list inside the board.
    const list = (
        await request(server.app)
            .post(`/boards/${board.id}/lists`)
            .set(token)
            .send({ title: "L" })
            .expect(201)
    ).body.list;

    // Extract the owner's user ID from the signup response.
    const userId = owner.res.body.user.id as string;

    // Return all data required by the tests.
    return { owner, token, workspaceId, board, list, userId };
}

// ============================================================
// 11. TEST WEBSOCKET HANDSHAKE SECURITY
// ============================================================

describe("handshake security", () => {
    // ----------------------------------------------------------
    // Test 1: Reject connection without a ticket.
    // ----------------------------------------------------------

    it("refuses a connection without a ticket (401)", async () => {
        // Start a real server.
        const server = await startServer("A");
        servers.push(server);

        // Try connecting with an empty ticket.
        //
        // openSocket() should reject because the gateway returns HTTP 401.
        await expect(openSocket(server.url, "")).rejects.toThrow("HTTP 401");
    });

    // ----------------------------------------------------------
    // Test 2: Reject an invalid ticket.
    // ----------------------------------------------------------

    it("refuses a made-up ticket (401)", async () => {
        const server = await startServer("A");
        servers.push(server);

        // Even if the ticket is provided, it must exist in Redis.
        await expect(openSocket(server.url, "not-a-real-ticket")).rejects.toThrow("HTTP 401");
    });

    // ----------------------------------------------------------
    // Test 3: Reject an incorrect Origin.
    // ----------------------------------------------------------

    it("refuses the wrong Origin (403), even with a valid ticket", async () => {
        const server = await startServer("A");
        servers.push(server);

        // Create a real user and get their ID.
        const { userId } = await createBoardWithList(server);

        // Generate a valid one-time WebSocket ticket.
        const ticket = await issueWsTicket(userId);

        // Try connecting with an untrusted Origin.
        //
        // The ticket is valid, but the Origin is not.
        // Therefore the gateway must reject the connection with 403.
        await expect(openSocket(server.url, ticket, "http://evil.example")).rejects.toThrow(
            "HTTP 403",
        );
    });

    // ----------------------------------------------------------
    // Test 4: A one-time ticket cannot be reused.
    // ----------------------------------------------------------

    it("a ticket works exactly ONCE", async () => {
        const server = await startServer("A");
        servers.push(server);

        const { userId } = await createBoardWithList(server);
        const ticket = await issueWsTicket(userId);

        // First connection: ticket is valid and gets consumed.
        track(await openSocket(server.url, ticket));

        // Second connection: same ticket has already been consumed.
        // The gateway must reject it.
        await expect(openSocket(server.url, ticket)).rejects.toThrow("HTTP 401");
    });

    // ----------------------------------------------------------
    // Test 5: REST endpoint can issue a ticket.
    // ----------------------------------------------------------

    it("the REST endpoint hands out tickets that open a socket", async () => {
        const server = await startServer("A");
        servers.push(server);

        const { token } = await createBoardWithList(server);

        // Request a WebSocket ticket using normal REST authentication.
        const res = await request(server.app).post("/realtime/ticket").set(token).expect(200);

        // Use the ticket returned by the REST endpoint
        // to establish a real WebSocket connection.
        const socket = track(await openSocket(server.url, res.body.ticket as string));

        // Wait until the gateway sends its initial hello message.
        const hello = await socket.waitFor((m) => m.type === "hello");

        // Verify that the hello message identifies server A.
        expect(hello).toMatchObject({
            type: "hello",
            instance: "A",
        });
    });
});

// ============================================================
// 12. TEST SUBSCRIPTION BEHAVIOUR
// ============================================================

describe("subscribing", () => {
    // ----------------------------------------------------------
    // Test 1: Workspace members can subscribe.
    // ----------------------------------------------------------

    it("members get 'subscribed' with the current sequence number", async () => {
        const server = await startServer("A");
        servers.push(server);

        const { userId, board } = await createBoardWithList(server);

        // Open an authenticated WebSocket connection.
        const socket = track(await openSocket(server.url, await issueWsTicket(userId)));

        // Ask the gateway to subscribe this connection to the board.
        socket.ws.send(
            JSON.stringify({
                type: "subscribe",
                boardId: board.id,
            }),
        );

        // Wait for the subscription acknowledgement.
        const ack = await socket.waitFor((m) => m.type === "subscribed");

        // Verify that the server acknowledged the correct board.
        expect(ack).toMatchObject({
            type: "subscribed",
            boardId: board.id,
        });
    });

    // ----------------------------------------------------------
    // Test 2: Non-members cannot subscribe.
    // ----------------------------------------------------------

    it("non-members get NOT_FOUND (and learn nothing about the board)", async () => {
        const server = await startServer("A");
        servers.push(server);

        // Create a board owned by one user.
        const { board } = await createBoardWithList(server);

        // Create a completely separate user.
        const outsider = await signupVerifiedUser(server.app);

        // Open a socket authenticated as the outsider.
        const socket = track(
            await openSocket(server.url, await issueWsTicket(outsider.res.body.user.id as string)),
        );

        // Outsider attempts to subscribe to the owner's board.
        socket.ws.send(
            JSON.stringify({
                type: "subscribe",
                boardId: board.id,
            }),
        );

        // Wait for the error message.
        const error = await socket.waitFor((m) => m.type === "error");

        // Gateway responds with NOT_FOUND.
        //
        // This intentionally avoids revealing whether the board
        // exists but the user lacks permission.
        expect(error).toMatchObject({
            code: "NOT_FOUND",
            boardId: board.id,
        });
    });

    // ----------------------------------------------------------
    // Test 3: Invalid messages are handled safely.
    // ----------------------------------------------------------

    it("rejects malformed messages without crashing", async () => {
        const server = await startServer("A");
        servers.push(server);

        const { userId } = await createBoardWithList(server);

        const socket = track(await openSocket(server.url, await issueWsTicket(userId)));

        // Send valid JSON but an invalid board ID.
        //
        // This is a schema-validation failure, not a JSON parsing failure.
        socket.ws.send(
            JSON.stringify({
                type: "subscribe",
                boardId: "not-a-uuid",
            }),
        );

        // The gateway should return BAD_MESSAGE.
        const error = await socket.waitFor((m) => m.type === "error");

        expect(error).toMatchObject({
            code: "BAD_MESSAGE",
        });

        // --------------------------------------------------------
        // Now test completely invalid JSON.
        // --------------------------------------------------------

        // Create a Promise that resolves when the socket closes.
        //
        // The close event provides a close code.
        const closed = new Promise<number>((resolve) => {
            socket.ws.once("close", (code) => resolve(code));
        });

        // This is not valid JSON.
        socket.ws.send("this is not json");

        // The gateway should close the connection with code 4400.
        expect(await closed).toBe(4400);
    });
});

// ============================================================
// 13. TEST REAL-TIME EVENT DELIVERY
// ============================================================

describe("events", () => {
    // ----------------------------------------------------------
    // Test 1: REST writes produce real-time WebSocket events.
    // ----------------------------------------------------------

    it("delivers an event for a REST write, with the origin client id and increasing seq", async () => {
        const server = await startServer("A");
        servers.push(server);

        const { userId, board, list, token } = await createBoardWithList(server);

        // Connect a browser client.
        const socket = track(await openSocket(server.url, await issueWsTicket(userId)));

        // Subscribe to the board.
        socket.ws.send(
            JSON.stringify({
                type: "subscribe",
                boardId: board.id,
            }),
        );

        // Wait until subscription is confirmed.
        const ack = await socket.waitFor((m) => m.type === "subscribed");

        // Save the sequence number at subscription time.
        //
        // This is our baseline.
        const startSeq = ack.type === "subscribed" ? ack.seq : -1;

        // --------------------------------------------------------
        // Perform a normal REST API write.
        // --------------------------------------------------------

        // Create a card through the REST API.
        //
        // x-client-id identifies the browser tab that initiated
        // the change.
        //
        // This allows the frontend to identify its own events.
        await request(server.app)
            .post(`/lists/${list.id}/cards`)
            .set(token)
            .set("x-client-id", "tab-aaaaaaaa-1111")
            .send({ title: "Hello" })
            .expect(201);

        // --------------------------------------------------------
        // Verify the resulting WebSocket event.
        // --------------------------------------------------------

        // Wait until we receive a card.created event.
        const message = await socket.waitFor(
            (m) => m.type === "event" && m.envelope.event.type === "card.created",
        );

        // Narrow the TypeScript union type.
        if (message.type !== "event") {
            throw new Error("expected an event");
        }

        // Verify which browser tab initiated the change.
        expect(message.envelope.originClientId).toBe("tab-aaaaaaaa-1111");

        // Verify which authenticated user performed the action.
        expect(message.envelope.actorId).toBe(userId);

        // Verify that the sequence number increased by exactly one.
        expect(message.envelope.seq).toBe(startSeq + 1);

        // Verify that the actual event contains the created card.
        expect(message.envelope.event).toMatchObject({
            type: "card.created",
            card: { title: "Hello" },
        });
    });

    // ----------------------------------------------------------
    // Test 2: Events work across multiple API servers.
    // ----------------------------------------------------------

    it("works ACROSS SERVERS: a write through server B reaches a socket on server A", async () => {
        // Start two independent API server instances.
        const serverA = await startServer("A");
        const serverB = await startServer("B");

        servers.push(serverA, serverB);

        // IMPORTANT:
        // Create the user, workspace, board, and list through server B.
        const { userId, board, list, token } = await createBoardWithList(serverB);

        // But connect the WebSocket client to server A.
        //
        // The watcher is connected to A, while the data was created
        // through B.
        const socket = track(await openSocket(serverA.url, await issueWsTicket(userId)));

        // Subscribe to the board through server A.
        socket.ws.send(
            JSON.stringify({
                type: "subscribe",
                boardId: board.id,
            }),
        );

        // Wait for subscription acknowledgement.
        await socket.waitFor((m) => m.type === "subscribed");

        // --------------------------------------------------------
        // Make a REST write through server B.
        // --------------------------------------------------------

        await request(serverB.app)
            .post(`/lists/${list.id}/cards`)
            .set(token)
            .send({ title: "From B" })
            .expect(201);

        // --------------------------------------------------------
        // Wait for the event on the socket connected to server A.
        // --------------------------------------------------------

        const message = await socket.waitFor(
            (m) => m.type === "event" && m.envelope.event.type === "card.created",
        );

        // Verify that an event was received.
        expect(message.type).toBe("event");

        // This proves:
        //
        // Server B publishes to Redis.
        // Redis distributes the event.
        // Server A receives the event.
        // Server A forwards it to its local WebSocket client.
    });

    // ----------------------------------------------------------
    // Test 3: Unsubscribed clients stop receiving events.
    // ----------------------------------------------------------

    it("stops delivering after unsubscribe", async () => {
        const server = await startServer("A");
        servers.push(server);

        const { userId, board, list, token } = await createBoardWithList(server);

        const socket = track(await openSocket(server.url, await issueWsTicket(userId)));

        // First subscribe to the board.
        socket.ws.send(
            JSON.stringify({
                type: "subscribe",
                boardId: board.id,
            }),
        );

        // Wait until subscription is confirmed.
        await socket.waitFor((m) => m.type === "subscribed");

        // Now unsubscribe from the board.
        socket.ws.send(
            JSON.stringify({
                type: "unsubscribe",
                boardId: board.id,
            }),
        );

        // Wait until the gateway confirms unsubscription.
        await socket.waitFor((m) => m.type === "unsubscribed");

        // --------------------------------------------------------
        // Perform a write after unsubscription.
        // --------------------------------------------------------

        await request(server.app)
            .post(`/lists/${list.id}/cards`)
            .set(token)
            .send({ title: "Silent" })
            .expect(201);

        // Give an incorrectly delivered event some time to arrive.
        //
        // This fixed delay is intentional here: unlike waitFor(),
        // we are checking that something does NOT arrive.
        await new Promise((resolve) => setTimeout(resolve, 200));

        // Verify that no event was received by this socket.
        expect(socket.messages.some((m) => m.type === "event")).toBe(false);
    });
});

// ============================================================
// 14. TEST PRESENCE
// ============================================================

describe("presence", () => {
    // ----------------------------------------------------------
    // Test: Presence updates when users join and leave.
    // ----------------------------------------------------------

    it("lists who is watching, and updates when someone leaves", async () => {
        const server = await startServer("A");
        servers.push(server);

        // Create board owner and board.
        const { owner, userId, board, workspaceId } = await createBoardWithList(server);

        // Add Bob to the owner's workspace as a member.
        //
        // Bob is allowed to access the board because he is a member.
        const bob = await joinWorkspace(server.app, owner, workspaceId, "member");

        // Extract Bob's user ID.
        const bobId = bob.res.body.user.id as string;

        // --------------------------------------------------------
        // Owner connects and subscribes.
        // --------------------------------------------------------

        const ownerSocket = track(await openSocket(server.url, await issueWsTicket(userId)));

        ownerSocket.ws.send(
            JSON.stringify({
                type: "subscribe",
                boardId: board.id,
            }),
        );

        await ownerSocket.waitFor((m) => m.type === "subscribed");

        // --------------------------------------------------------
        // Bob connects and subscribes.
        // --------------------------------------------------------

        const bobSocket = track(await openSocket(server.url, await issueWsTicket(bobId)));

        bobSocket.ws.send(
            JSON.stringify({
                type: "subscribe",
                boardId: board.id,
            }),
        );

        await bobSocket.waitFor((m) => m.type === "subscribed");

        // --------------------------------------------------------
        // Verify that both users appear in presence.
        // --------------------------------------------------------

        // The owner's socket should receive a presence message
        // containing two distinct user IDs: owner and Bob.
        //
        // We wait until a presence message has exactly two users.
        const both = await ownerSocket.waitFor(
            (m) => m.type === "presence" && m.userIds.length === 2,
        );

        // Verify that the presence list contains both users.
        //
        // Sorting both arrays ensures that comparison does not
        // depend on the order in which Redis returns the users.
        expect(both.type === "presence" ? [...both.userIds].sort() : []).toEqual(
            [userId, bobId].sort(),
        );

        // --------------------------------------------------------
        // Bob disconnects.
        // --------------------------------------------------------

        bobSocket.ws.close();

        // Wait until the owner's socket receives an updated
        // presence message containing only the owner.
        const alone = await ownerSocket.waitFor(
            (m) => m.type === "presence" && m.userIds.length === 1 && m.userIds[0] === userId,
        );

        // Verify that the received message is a presence message.
        expect(alone.type).toBe("presence");
    });
});

// ============================================================
// 15. FINAL DATABASE CONNECTION CHECK
// ============================================================

// This afterEach hook checks that the PostgreSQL pool is still
// responsive after the test finishes.
//
// pool.query("select 1") is a lightweight query.
//
// It helps ensure that the database connection pool remains
// usable and doesn't leave the test process with broken state.
afterEach(async () => {
    await pool.query("select 1");
});
