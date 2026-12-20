import { z } from "zod";
import {
    AcceptInviteSchema,
    ApiErrorSchema,
    CreateBoardSchema,
    CreateCardSchema,
    CreateInviteSchema,
    CreateLabelSchema,
    CreateListSchema,
    CreateWorkspaceSchema,
    ForgotPasswordSchema,
    LoginSchema,
    MoveCardSchema,
    MoveListSchema,
    ResetPasswordSchema,
    SetCardAssigneesSchema,
    SetCardLabelsSchema,
    SignupSchema,
    UpdateBoardSchema,
    UpdateCardSchema,
    UpdateLabelSchema,
    UpdateListSchema,
    VerifyEmailSchema,
    CreateCommentSchema,
    UpdateCommentSchema,
} from "@flowboard/shared";

type Method = "get" | "post" | "put" | "patch" | "delete";

interface Endpoint {
    method: Method;
    path: string; // OpenAPI style: /boards/{id}
    tag: string; // groups endpoints in the docs UI
    summary: string;
    auth: boolean; // needs "Authorization: Bearer ..."?
    body?: z.ZodType; // request body schema, if any
    status: number; // the success status code
    query?: string[]; // documented query parameters
}

// Small helper so each registry line stays short.
function endpoint(
    method: Method,
    path: string,
    tag: string,
    summary: string,
    options: { auth?: boolean; body?: z.ZodType; status?: number; query?: string[] } = {},
): Endpoint {
    return {
        method,
        path,
        tag,
        summary,
        auth: options.auth ?? true,
        body: options.body,
        status: options.status ?? 200,
        query: options.query,
    };
}

// ---------------------------------------------------------------
// THE REGISTRY: keep in sync with the route files (see Exercises).
// ---------------------------------------------------------------
const endpoints: Endpoint[] = [
    // Auth
    endpoint("post", "/auth/signup", "Auth", "Create an account", {
        auth: false,
        body: SignupSchema,
        status: 201,
    }),
    endpoint("post", "/auth/login", "Auth", "Log in", { auth: false, body: LoginSchema }),
    endpoint("post", "/auth/refresh", "Auth", "Rotate the refresh cookie, get a new access token", {
        auth: false,
    }),
    endpoint("post", "/auth/logout", "Auth", "Log out", { auth: false, status: 204 }),
    endpoint("get", "/auth/me", "Auth", "Who am I?"),
    endpoint("post", "/auth/verify-email", "Auth", "Verify an email address", {
        auth: false,
        body: VerifyEmailSchema,
        status: 204,
    }),
    endpoint("post", "/auth/resend-verification", "Auth", "Send a new verification email", {
        status: 202,
    }),
    endpoint("post", "/auth/password/forgot", "Auth", "Email a password reset link", {
        auth: false,
        body: ForgotPasswordSchema,
        status: 202,
    }),
    endpoint("post", "/auth/password/reset", "Auth", "Choose a new password", {
        auth: false,
        body: ResetPasswordSchema,
        status: 204,
    }),

    // Workspaces
    endpoint("get", "/workspaces", "Workspaces", "My workspaces"),
    endpoint("post", "/workspaces", "Workspaces", "Create a workspace", {
        body: CreateWorkspaceSchema,
        status: 201,
    }),
    endpoint("get", "/workspaces/{id}", "Workspaces", "One workspace"),
    endpoint("get", "/workspaces/{id}/members", "Workspaces", "Members of a workspace"),
    endpoint("post", "/workspaces/{id}/invites", "Workspaces", "Invite someone by email", {
        body: CreateInviteSchema,
        status: 201,
    }),
    endpoint("post", "/invites/accept", "Workspaces", "Accept an invitation", {
        body: AcceptInviteSchema,
    }),

    // Boards
    endpoint("get", "/workspaces/{id}/boards", "Boards", "List boards (paginated)", {
        query: ["limit", "cursor", "archived"],
    }),
    endpoint("post", "/workspaces/{id}/boards", "Boards", "Create a board", {
        body: CreateBoardSchema,
        status: 201,
    }),
    endpoint("get", "/boards/{id}", "Boards", "Load a whole board"),
    endpoint("patch", "/boards/{id}", "Boards", "Update or archive a board", {
        body: UpdateBoardSchema,
    }),
    endpoint("delete", "/boards/{id}", "Boards", "Delete a board (owner only)", { status: 204 }),

    // Lists
    endpoint("post", "/boards/{id}/lists", "Lists", "Add a list", {
        body: CreateListSchema,
        status: 201,
    }),
    endpoint("patch", "/lists/{id}", "Lists", "Rename a list", { body: UpdateListSchema }),
    endpoint("post", "/lists/{id}/move", "Lists", "Reorder a list", { body: MoveListSchema }),
    endpoint("delete", "/lists/{id}", "Lists", "Delete a list", { status: 204 }),

    // Cards
    endpoint("post", "/lists/{id}/cards", "Cards", "Add a card", {
        body: CreateCardSchema,
        status: 201,
    }),
    endpoint("get", "/cards/{id}", "Cards", "One card"),
    endpoint("patch", "/cards/{id}", "Cards", "Edit a card (needs version)", {
        body: UpdateCardSchema,
    }),
    endpoint("post", "/cards/{id}/move", "Cards", "Move a card", { body: MoveCardSchema }),
    endpoint("delete", "/cards/{id}", "Cards", "Delete a card", { status: 204 }),
    endpoint("put", "/cards/{id}/labels", "Cards", "Replace a card's labels", {
        body: SetCardLabelsSchema,
    }),
    endpoint("put", "/cards/{id}/assignees", "Cards", "Replace a card's assignees", {
        body: SetCardAssigneesSchema,
    }),

    // Labels
    endpoint("post", "/boards/{id}/labels", "Labels", "Create a label", {
        body: CreateLabelSchema,
        status: 201,
    }),
    endpoint("patch", "/labels/{id}", "Labels", "Edit a label", { body: UpdateLabelSchema }),
    endpoint("delete", "/labels/{id}", "Labels", "Delete a label", { status: 204 }),
    endpoint("post", "/realtime/ticket", "Realtime", "Get a one-time WebSocket ticket"),
    endpoint("get", "/cards/{id}/comments", "Comments", "List comments (newest first)", {
        query: ["limit", "cursor"],
    }),
    endpoint("post", "/cards/{id}/comments", "Comments", "Add a comment", {
        body: CreateCommentSchema,
        status: 201,
    }),
    endpoint("patch", "/comments/{id}", "Comments", "Edit your comment", {
        body: UpdateCommentSchema,
    }),
    endpoint("delete", "/comments/{id}", "Comments", "Delete a comment", { status: 204 }),
    endpoint("get", "/boards/{id}/activity", "Activity", "The board's activity feed", {
        query: ["limit", "cursor"],
    }),
    endpoint("get", "/notifications", "Notifications", "My notifications", {
        query: ["limit", "cursor", "unread"],
    }),
    endpoint("get", "/notifications/unread-count", "Notifications", "How many unread"),
    endpoint("post", "/notifications/read-all", "Notifications", "Mark everything read", {
        status: 204,
    }),
    endpoint("post", "/notifications/{id}/read", "Notifications", "Mark one read", { status: 204 }),
];

// zod schema -> JSON Schema. "any" for the odd shape that cannot be represented.
function toJsonSchema(schema: z.ZodType): unknown {
    return z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
}

const errorRef = { $ref: "#/components/schemas/ApiError" };
const errorResponses = {
    "400": {
        description: "Validation error",
        content: { "application/json": { schema: errorRef } },
    },
    "401": { description: "Not logged in", content: { "application/json": { schema: errorRef } } },
    "403": { description: "Not allowed", content: { "application/json": { schema: errorRef } } },
    "404": { description: "Not found", content: { "application/json": { schema: errorRef } } },
};

export function buildOpenApiSpec(): Record<string, unknown> {
    const paths: Record<string, Record<string, unknown>> = {};

    for (const e of endpoints) {
        const pathItem = (paths[e.path] ??= {});

        // "/boards/{id}" -> a required path parameter called "id".
        const pathParams = [...e.path.matchAll(/\{(\w+)\}/g)].map((m) => ({
            name: m[1] ?? "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
        }));
        const queryParams = (e.query ?? []).map((name) => ({
            name,
            in: "query",
            required: false,
            schema: { type: "string" },
        }));

        pathItem[e.method] = {
            tags: [e.tag],
            summary: e.summary,
            security: e.auth ? [{ bearerAuth: [] }] : [],
            parameters: [...pathParams, ...queryParams],
            requestBody: e.body
                ? {
                      required: true,
                      content: { "application/json": { schema: toJsonSchema(e.body) } },
                  }
                : undefined,
            responses: { [String(e.status)]: { description: "Success" }, ...errorResponses },
        };
    }

    return {
        openapi: "3.1.0",
        info: { title: "Flowboard API", version: "0.2.0" },
        components: {
            securitySchemes: {
                bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
            },
            schemas: { ApiError: toJsonSchema(ApiErrorSchema) },
        },
        paths,
    };
}
