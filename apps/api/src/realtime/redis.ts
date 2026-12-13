import { Redis } from "ioredis";
import { env } from "../config/env";
import { logger } from "../lib/logger";

function createConnection(name: string): Redis {
    const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2 });

    // Without this listenere a connection error would crash the whole process.
    connection.on("error", (err) => {
        logger.error({ err, connection: name }, "redis connection error");
    });
    return connection;
}

// Used for normal commands: PUBLISH , GET, SET, ZADD...
export const redis = createConnection("commands");

// Each gateway makes its own , because a subscribed connection cannot run commands.
export function createSubscriber(): Redis {
    return createConnection("subscriber");
}

export async function closeRedis(): Promise<void> {
    try {
        await redis.quit();
    } catch {
        redis.disconnect(); // quit failed (not connected): just drop it
    }
}
