import { describe, expect, it } from "vitest";
import { AppError } from "../lib/errors";
import { assertCan, can } from "./policy";

describe("authorization policy", () => {
    it("owners can invite members", () => {
        expect(can("owner", "member:invite")).toBe(true);
    });

    it("members can write boards but cannot invite", () => {
        expect(can("member", "board:write")).toBe(true);
        expect(can("member", "member:invite")).toBe(false);
    });

    it("viewers are read-only", () => {
        expect(can("viewer", "board:read")).toBe(true);
        expect(can("viewer", "board:write")).toBe(false);
        expect(can("viewer", "comment:write")).toBe(false);
    });

    it("assertCan throws a 403 AppError when not allowed", () => {
        try {
            assertCan("viewer", "board:write");
            throw new Error("expected assertCan to throw");
        } catch (err) {
            expect(err).toBeInstanceOf(AppError);
            expect((err as AppError).status).toBe(403);
        }
    });

    it("only owners can delete boards", () => {
        expect(can("owner", "board:delete")).toBe(true);
        expect(can("member", "board:delete")).toBe(false);
        expect(can("viewer", "board:delete")).toBe(false);
    });

    it("only owners can moderate comments", () => {
        expect(can("owner", "comment:moderate")).toBe(true);
        expect(can("member", "comment:moderate")).toBe(false);
        expect(can("viewer", "comment:moderate")).toBe(false);
    });
});
