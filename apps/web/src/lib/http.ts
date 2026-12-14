import {
    ApiErrorSchema,
    AuthResponseSchema,
    CLIENT_ID_HEADER,
    type AuthResponse,
} from "@flowboard/shared";
import { type z } from "zod";
import { getAccessToken, notifySessionExpired, setAccessToken } from "./tokenStore";
import { CLIENT_ID } from "./clientId";

// Everything goes through Vite's proxy at /api in dev
const API_BASE = "/api";

// The server requires this header on cookie-based endpoints (csrf defence).
// Must match CLIENT_HEADER_NAME in apps/api/src/config/constants.ts.
const CLIENT_HEADER = "x-flowboard-client";
const FAKE_LATENCY_MS = Number(import.meta.env.VITE_FAKE_LATENCY_MS ?? 0);

//--------------------------------------------------------
// One error type for every failed request
//--------------------------------------------------------
export class ApiRequestError extends Error {
    readonly status: number; // HTTP status, e.g. 404
    readonly code: string; // machine code from the server, e.g. "VERSION_CONFLICT"
    readonly details?: unknown; // extra info, e.g. which form fields  were invalid

    constructor(status: number, code: string, message: string, details?: unknown) {
        super(message);
        this.name = "ApiRequestError";
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

// Type guard: "is this unknown thing one of OUR api errors?"
export function isApiError(error: unknown): error is ApiRequestError {
    return error instanceof ApiRequestError;
}

// Turn a failed Response into an ApiRequestError, using the server's standard error shape.
async function toApiError(res: Response): Promise<ApiRequestError> {
    try {
        const json: unknown = await res.json();
        const parsed = ApiErrorSchema.safeParse(json);
        if (parsed.success) {
            const { code, message, details } = parsed.data.error;
            return new ApiRequestError(res.status, code, message, details);
        }
    } catch {
        // The body was not JSON (e.g. a proxy error page). Fall through.
    }
    return new ApiRequestError(
        res.status,
        "HTTP_ERROR",
        `Request failed with status ${res.status}`,
    );
}

//--------------------------------------------------------
// Silent refresh (single flight + cross-tab lock)
//--------------------------------------------------------
async function doRefresh(): Promise<AuthResponse> {
    // The refresh token travels automatically as an httpOnly cookie (same origin).
    const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        headers: { [CLIENT_HEADER]: "web" },
    });
    if (!res.ok) throw await toApiError(res);

    const data = AuthResponseSchema.parse(await res.json());
    setAccessToken(data.accessToken);
    return data;
}

// If a refresh is already running, everyone shares That promise.
let refreshInFlight: Promise<AuthResponse> | null = null;

export function refreshSession(): Promise<AuthResponse> {
    if (!refreshInFlight) {
        // navigator.locks makes OTHER TABS wait their turn too (Web Locks API).
        const run =
            "locks" in navigator
                ? navigator.locks.request("flowboard-refresh", () => doRefresh())
                : doRefresh();

        refreshInFlight = run.finally(() => {
            refreshInFlight = null; // allow a future refresh once this one is done
        });
    }
    return refreshInFlight;
}

// ---------------------------------------------------------------
// The core request function
// ---------------------------------------------------------------
interface RequestOptions {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    body?: unknown; // will be JSON.stringify'd
    query?: Record<string, string | number | boolean | undefined>; // undefined values are skipped
    auth?: boolean; // default true: attach the token and refresh on 401
    withClientHeader?: boolean; // add the CSRF header (refresh/logout)
    signal?: AbortSignal; // lets React Query cancel requests we no longer need
}

function buildUrl(path: string, query?: RequestOptions["query"]): string {
    const url = new URL(`${API_BASE}${path}`, window.location.origin);
    for (const [key, value] of Object.entries(query ?? {})) {
        if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url.pathname + url.search;
}

async function request(path: string, options: RequestOptions): Promise<Response> {
    const useAuth = options.auth ?? true;

    // One attempt = one fetch. We remember WHICH token it used.
    const attempt = async () => {
        const usedToken = getAccessToken();
        const headers = new Headers();
        if (options.body !== undefined) headers.set("content-type", "application/json");
        if (options.withClientHeader) headers.set(CLIENT_HEADER, "web");
        if (useAuth && usedToken) headers.set("authorization", `Bearer ${usedToken}`);
        if (FAKE_LATENCY_MS > 0) {
            await new Promise((resolve) => setTimeout(resolve, FAKE_LATENCY_MS));
        }
        headers.set(CLIENT_ID_HEADER, CLIENT_ID);

        const res = await fetch(buildUrl(path, options.query), {
            method: options.method ?? "GET",
            headers,
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
            signal: options.signal,
        });
        return { res, usedToken };
    };

    const first = await attempt();
    let res = first.res;

    if (res.status === 401 && useAuth) {
        // Only refresh if the token has NOT already been replaced by someone else.
        if (getAccessToken() === first.usedToken) {
            try {
                await refreshSession();
            } catch (error) {
                // A 401 from the refresh endpoint means the session is truly over.
                if (isApiError(error) && error.status === 401) {
                    setAccessToken(null);
                    notifySessionExpired();
                    throw await toApiError(res);
                }
                throw error; // a network failure is NOT a logout
            }
        }
        res = (await attempt()).res; // retry exactly ONCE
    }

    if (!res.ok) throw await toApiError(res);
    return res;
}

// ---------------------------------------------------------------
// The two public functions
// ---------------------------------------------------------------

// For endpoints that return JSON. The response is VALIDATED by the zod schema,
// so the return value is both typed and proven to match.
export async function apiFetch<S extends z.ZodType>(
    path: string,
    options: RequestOptions & { schema: S },
): Promise<z.infer<S>> {
    const res = await request(path, options);
    const json: unknown = await res.json();

    const parsed = options.schema.safeParse(json);
    if (!parsed.success) {
        // The server answered 2xx but with the wrong shape. That is a bug somewhere.
        console.error("Unexpected response shape", path, parsed.error.issues);
        throw new ApiRequestError(
            500,
            "INVALID_RESPONSE",
            "The server sent an unexpected response",
        );
    }
    return parsed.data;
}

// For endpoints where we do not need the body (204 No Content, or we ignore it).
export async function apiSend(path: string, options: RequestOptions = {}): Promise<void> {
    await request(path, options);
}
