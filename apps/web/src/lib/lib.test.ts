import { describe, expect, it } from "vitest";
import { readableTextColor } from "./color";
import { isoToLocalInput, isOverdue, localInputToIso } from "./dates";
import { timeAgo } from "./dates";

describe("dates", () => {
    it("round-trips a due date through the datetime-local format", () => {
        const iso = "2026-12-24T10:00:00.000Z";
        const local = isoToLocalInput(iso); // "YYYY-MM-DDTHH:mm" in the machine's time zone
        expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
        expect(localInputToIso(local)).toBe(iso); // converting back gives the same instant
    });

    it("treats an empty input as 'no due date'", () => {
        expect(isoToLocalInput(null)).toBe("");
        expect(localInputToIso("")).toBeNull();
    });

    it("detects overdue dates relative to a given 'now'", () => {
        const now = new Date("2026-06-01T00:00:00Z");
        expect(isOverdue("2026-05-31T00:00:00Z", now)).toBe(true);
        expect(isOverdue("2026-06-02T00:00:00Z", now)).toBe(false);
    });
});

describe("readableTextColor", () => {
    it("uses dark text on light backgrounds and light text on dark ones", () => {
        expect(readableTextColor("#ffff00")).toBe("#000000");
        expect(readableTextColor("#0a1a3a")).toBe("#ffffff");
    });

    it("falls back to black for invalid input", () => {
        expect(readableTextColor("not-a-colour")).toBe("#000000");
    });
});

describe("timeAgo", () => {
    const now = new Date("2026-06-01T12:00:00Z");
    it("speaks in human units", () => {
        expect(timeAgo("2026-06-01T11:59:50Z", now, "en")).toBe("just now");
        expect(timeAgo("2026-06-01T11:55:00Z", now, "en")).toMatch(/5 minutes ago/);
        expect(timeAgo("2026-06-01T09:00:00Z", now, "en")).toMatch(/3 hours ago/);
        expect(timeAgo("2026-05-30T12:00:00Z", now, "en")).toMatch(/2 days ago/);
    });
});
