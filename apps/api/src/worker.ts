import { env } from "./config/env"; // validates the environment (fails fast)
import { pool } from "./db/client";
import { startWorkers } from "./jobs/workers";
import { closeBullConnection } from "./jobs/connection";
import { logger } from "./lib/logger";
import { closeRedis } from "./realtime/redis";

logger.info({ nodeEnv: env.NODE_ENV }, "starting worker process");
const workers = startWorkers();

async function shutdown(signal: string): Promise<void> {
    logger.info({ signal }, "worker shutting down");
    setTimeout(() => process.exit(1), 15_000).unref(); // do not hang forever
    try {
        await workers.close();
        await closeBullConnection();
        await pool.end();
        await closeRedis();
        process.exit(0);
    } catch (err) {
        logger.error({ err }, "error during worker shutdown");
        process.exit(1);
    }
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
