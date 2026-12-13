import type { BoardEnvelopeDraft, BoardEvent } from "@flowboard/shared";
import { SEQ_TTL_SECONDS } from "../config/constants";
import { logger } from "../lib/logger";
import { getRequestContext } from "../lib/requestContext";
import { eventChannel, seqKey } from "./keys";
import { redis } from "./redis";

// Runs INSIDE Redis, atomically:
//   1) add 1 to this board's counter
//   2) keep the counter alive for a week
//   3) publish "<seq>|<envelope json>" on the board's channel
// KEYS[1] = counter key, KEYS[2] = channel, ARGV[1] = envelope JSON, ARGV[2] = ttl seconds

const PUBLISH_SCRIPT = `
local seq = redis.call('INCR', KEYS[1])
redis.call('EXPIRE', KEYS[1], ARGV[2])
redis.call('PUBLISH', KEYS[2], seq .. '|' .. ARGV[1])
return seq
`;

// Fire and forget. Call it AFTER the database transaction has committed.
export function publishBoardEvent(boardId: string, event: BoardEvent): void {
    // Read the context NOW, synchronously, before anything else can change it .
    const context = getRequestContext();

    const draft: BoardEnvelopeDraft = {
        boardId,
        actorId: context?.actorId ?? null,
        originClientId: context?.clientId ?? null,
        ts: new Date().toISOString(),
        event,
    };

    redis
        .eval(
            PUBLISH_SCRIPT,
            2,
            seqKey(boardId),
            eventChannel(boardId),
            JSON.stringify(draft),
            SEQ_TTL_SECONDS,
        )
        .catch((err: unknown) => {
            // The save already worked. Never fail the request because of real-time.
            logger.error({ err, boardId, type: event.type }, "failed to publish board event");
        });
}
