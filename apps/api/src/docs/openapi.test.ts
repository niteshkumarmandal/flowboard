import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";

describe("OpenAPI document", () => {
    it("is served and describes endpoints with request bodies generated from zod", async () => {
        const res = await request(createApp()).get("/openapi.json");

        expect(res.status).toBe(200);
        expect(res.body.openapi).toMatch(/^3\.1/);
        expect(res.body.paths["/boards/{id}"].get).toBeDefined();

        // The request body for signup came from SignupSchema (so it knows about "password").
        const signupBody =
            res.body.paths["/auth/signup"].post.requestBody.content["application/json"].schema;
        expect(Object.keys(signupBody.properties)).toContain("password");
    });
});
