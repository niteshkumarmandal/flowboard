import type { BoardDetail } from "@flowboard/shared";
import type { QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createQueryClient } from "@/lib/queryClient";
import { queryKeys } from "@/lib/queryKeys";
import { IDS, makeBoard, titlesIn } from "@/test/fixtures";
import { apiError, createWrapper, json, mockFetch } from "@/test/utils";
import { applyCardMove } from "./boardUpdates";
import { describeMoveError, useMoveCard } from "./moveHooks";

const move = { cardId: IDS.c, listId: IDS.todo, prevCardId: IDS.a }; // To do: A, B, C -> A, C, B

function setup() {
    const client = createQueryClient();
    client.setQueryData(queryKeys.board(IDS.board), makeBoard());
    return { client, wrapper: createWrapper(client) };
}

function cachedBoard(client: QueryClient): BoardDetail {
    const board = client.getQueryData<BoardDetail>(queryKeys.board(IDS.board));
    if (!board) throw new Error("board missing from the cache");
    return board;
}

describe("useMoveCard (optimistic)", () => {
    it("changes the cache IMMEDIATELY, before the server answers", async () => {
        const { client, wrapper } = setup();

        // The fake server will not answer until we say so.
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const movedCard = applyCardMove(makeBoard(), move).cards.find((c) => c.id === IDS.c);

        mockFetch({
            [`POST /api/cards/${IDS.c}/move`]: async () => {
                await gate; // waits here
                return json(200, { card: movedCard });
            },
        });

        const { result } = renderHook(() => useMoveCard(IDS.board), { wrapper });

        await act(async () => {
            result.current.mutate(move);
        });

        // The server has NOT answered yet, but the board already shows the new order:
        expect(result.current.isPending).toBe(true);
        expect(titlesIn(cachedBoard(client), IDS.todo)).toEqual(["A", "C", "B"]);

        release();
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(titlesIn(cachedBoard(client), IDS.todo)).toEqual(["A", "C", "B"]); // still there
    });

    it("ROLLS BACK to the original board when the server refuses", async () => {
        const { client, wrapper } = setup();
        mockFetch({
            [`POST /api/cards/${IDS.c}/move`]: () =>
                json(404, apiError("NOT_FOUND", "Card not found")),
        });

        const { result } = renderHook(() => useMoveCard(IDS.board), { wrapper });

        await act(async () => {
            result.current.mutate(move);
        });
        await waitFor(() => expect(result.current.isError).toBe(true));

        // Back to exactly what we started with:
        expect(cachedBoard(client)).toEqual(makeBoard());
    });
});

describe("describeMoveError", () => {
    it("explains the common failures in plain language", () => {
        const err = (status: number, code: string) => ({
            status,
            code,
            message: "x",
            name: "ApiRequestError",
        });
        // describeMoveError only looks at ApiRequestError instances, so build real ones:
        return import("@/lib/http").then(({ ApiRequestError }) => {
            expect(describeMoveError(new ApiRequestError(404, "NOT_FOUND", "x"), "card")).toMatch(
                /deleted by someone else/,
            );
            expect(describeMoveError(new ApiRequestError(403, "FORBIDDEN", "x"), "card")).toMatch(
                /permission/,
            );
            expect(
                describeMoveError(new ApiRequestError(409, "BOARD_ARCHIVED", "x"), "list"),
            ).toMatch(/archived/);
            expect(describeMoveError(new Error("network down"), "list")).toMatch(/put back/);
            void err; // (keeps the helper above referenced)
        });
    });
});
