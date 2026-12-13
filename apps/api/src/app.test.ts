import { describe, it, expect } from "vitest";
import request from "supertest";
import { ApiErrorSchema, HealthResponseSchema } from "@flowboard/shared";
import { createApp } from "./app";

// describe() groups related tests under a name.
describe("API basics", () => {
    const app = createApp();

    // it() is one test: "it should do X".
    it("GET /health returns 200 and a valid body", async () => {
        const res = await request(app).get("/health");

        expect(res.status).toBe(200);

        // parse() throws if the body doesn't match the shared schema => the test fails.
        const body = HealthResponseSchema.parse(res.body);
        expect(body.status).toBe("ok");
    });

    it("adds an x-request-id header to every response", async () => {
        const res = await request(app).get("/health");
        expect(res.headers["x-request-id"]).toBeTruthy();
    });

    it("unknown routes return a JSON 404 in the standard error shape", async () => {
        const res = await request(app).get("/does-not-exist");

        expect(res.status).toBe(404);
        const body = ApiErrorSchema.parse(res.body);
        expect(body.error.code).toBe("NOT_FOUND");
    });
});
