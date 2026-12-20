import type { ActivityEntry } from "@flowboard/shared";
import { describe, expect, it } from "vitest";
import { IDS, uuid } from "@/test/fixtures";
import { describeActivity } from "./describeActivity";

const names: Record<string, string> = { [uuid(1)]: "Asha", [uuid(2)]: "Bob" };
const nameOf = (id: string | null) => (id ? (names[id] ?? "Someone") : "Someone");

const entry = (event: ActivityEntry["event"]): ActivityEntry => ({
    id: uuid(100),
    boardId: IDS.board,
    actorId: uuid(1),
    createdAt: "2026-01-01T00:00:00.000Z",
    event,
});

describe("describeActivity", () => {
    it("describes a move", () => {
        const text = describeActivity(
            entry({
                type: "card.moved",
                data: {
                    cardId: IDS.a,
                    cardTitle: "Write spec",
                    fromListTitle: "To do",
                    toListTitle: "Done",
                },
            }),
            nameOf,
        );
        expect(text).toBe('Asha moved "Write spec" from To do to Done');
    });

    it("names the assignee", () => {
        const text = describeActivity(
            entry({
                type: "card.assigned",
                data: { cardId: IDS.a, cardTitle: "Write spec", assigneeId: uuid(2) },
            }),
            nameOf,
        );
        expect(text).toBe('Asha assigned Bob to "Write spec"');
    });

    it("lists what was edited", () => {
        const text = describeActivity(
            entry({
                type: "card.updated",
                data: { cardId: IDS.a, cardTitle: "X", fields: ["title", "dueAt"] },
            }),
            nameOf,
        );
        expect(text).toBe('Asha changed the title, due date of "X"');
    });

    it("falls back to 'Someone' for an unknown actor", () => {
        const unknownActor = { ...entry({ type: "board.archived", data: {} }), actorId: null };
        expect(describeActivity(unknownActor, nameOf)).toBe("Someone archived this board");
    });
});
