import { Redis } from "ioredis";
import { env } from "../config/env";
import { logger } from "../lib/logger";

let connection: Redis | undefined;

// BullMQ needs "maxRetriesPerRequest: null" because workers wait on blocking commands.
export function getBullConnection(): Redis {
    if (!connection) {
        connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
        connection.on("error", (err) => logger.error({ err }, "bullmq redis connection error"));
    }
    return connection;
}

export async function closeBullConnection(): Promise<void> {
    if (!connection) return;
    try {
        await connection.quit();
    } catch {
        connection.disconnect();
    }
    connection = undefined;
}
