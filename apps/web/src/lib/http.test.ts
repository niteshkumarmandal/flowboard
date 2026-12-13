import { AuthResponseSchema, type AuthResponse } from "@flowboard/shared";
import { z } from "zod";
import { describe, expect, it, vi } from "vitest";
import { apiError, authResponse, json, mockFetch } from "@/test/utils";
import { apiFetch, ApiRequestError } from "./http";
import { getAccessToken, onSessionExpired, setAccessToken } from "./tokenStore";

const ThingSchema = z.object({ ok: z.boolean() });
const unauthorized = () => json(401, apiError("UNAUTHORIZED", "Invalid or expired access token"));

describe("apiFetch", () => {
    it("sends the access token as a Bearer header", async () => {
        setAccessToken("abc");
        const fetchMock = mockFetch({
            "GET /api/thing": (req) => {
                expect(req.headers.get("authorization")).toBe("Bearer abc");
                return json(200, { ok: true });
            },
        });

        const result = await apiFetch("/thing", { schema: ThingSchema });

        expect(result).toEqual({ ok: true });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("refreshes once on a 401, then retries with the new token", async () => {
        setAccessToken("old");
        mockFetch({
            "GET /api/thing": (req) =>
                req.headers.get("authorization") === "Bearer new"
                    ? json(200, { ok: true })
                    : unauthorized(),
            "POST /api/auth/refresh": (req) => {
                expect(req.headers.get("x-flowboard-client")).toBe("web"); // the CSRF header
                return json(200, authResponse("new"));
            },
        });

        const result = await apiFetch("/thing", { schema: ThingSchema });

        expect(result).toEqual({ ok: true });
        expect(getAccessToken()).toBe("new"); // the new token was stored
    });

    it("makes only ONE refresh call when several requests fail at once (single flight)", async () => {
        setAccessToken("old");
        let refreshCalls = 0;
        mockFetch({
            "GET /api/thing": (req) =>
                req.headers.get("authorization") === "Bearer new"
                    ? json(200, { ok: true })
                    : unauthorized(),
            "POST /api/auth/refresh": async () => {
                refreshCalls += 1;
                await new Promise((resolve) => setTimeout(resolve, 20)); // slow, so the others pile up
                return json(200, authResponse("new"));
            },
        });

        const results = await Promise.all([
            apiFetch("/thing", { schema: ThingSchema }),
            apiFetch("/thing", { schema: ThingSchema }),
            apiFetch("/thing", { schema: ThingSchema }),
        ]);

        expect(results).toHaveLength(3);
        expect(refreshCalls).toBe(1); // NOT 3. Three would look like token theft to the server.
    });

    it("announces an expired session when the refresh is rejected", async () => {
        setAccessToken("old");
        mockFetch({
            "GET /api/thing": () => unauthorized(),
            "POST /api/auth/refresh": () => json(401, apiError("UNAUTHORIZED", "Session expired")),
        });
        const listener = vi.fn();
        const unsubscribe = onSessionExpired(listener);

        await expect(apiFetch("/thing", { schema: ThingSchema })).rejects.toBeInstanceOf(
            ApiRequestError,
        );

        expect(listener).toHaveBeenCalledTimes(1);
        expect(getAccessToken()).toBeNull();
        unsubscribe();
    });

    it("does NOT try to refresh when auth is false (a wrong password is also a 401)", async () => {
        const fetchMock = mockFetch({
            "POST /api/auth/login": () =>
                json(401, apiError("UNAUTHORIZED", "Invalid email or password")),
        });

        await expect(
            apiFetch("/auth/login", {
                method: "POST",
                body: {},
                auth: false,
                schema: AuthResponseSchema,
            }),
        ).rejects.toMatchObject({ status: 401, message: "Invalid email or password" });

        expect(fetchMock).toHaveBeenCalledTimes(1); // no refresh attempt
    });

    it("turns the server's error body into an ApiRequestError with code and details", async () => {
        mockFetch({
            "GET /api/thing": () =>
                json(400, {
                    error: {
                        code: "VALIDATION_ERROR",
                        message: "Invalid request",
                        details: [{ path: "title" }],
                    },
                }),
        });

        await expect(
            apiFetch("/thing", { auth: false, schema: ThingSchema }),
        ).rejects.toMatchObject({
            status: 400,
            code: "VALIDATION_ERROR",
            details: [{ path: "title" }],
        });
    });

    it("rejects a 2xx response that does not match the schema", async () => {
        mockFetch({ "GET /api/thing": () => json(200, { unexpected: "shape" }) });
        vi.spyOn(console, "error").mockImplementation(() => undefined); // hide the expected log

        await expect(
            apiFetch("/thing", { auth: false, schema: ThingSchema }),
        ).rejects.toMatchObject({
            code: "INVALID_RESPONSE",
        });
    });
});

// A tiny type check so the helper stays in sync with the shared schema.
const _typecheck: AuthResponse = authResponse("x");
void _typecheck;
