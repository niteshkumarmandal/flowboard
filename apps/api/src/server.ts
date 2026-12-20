import { env } from "./config/env";
import { logger } from "./lib/logger";
import { createApp } from "./app";
import { pool } from "./db/client";
import { attachGateway } from "./realtime/gateway";
import { closeRedis } from "./realtime/redis";
import { startWorkers } from "./jobs/workers";
import { closeBullConnection } from "./jobs/connection";

const app = createApp();

const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, nodeEnv: env.NODE_ENV }, "API listening");
});

// WebSockets live on the SAME HTTP server (same port) at /ws.
const gateway = attachGateway(server);
// Development and small deployments: run the workers inside the API process.
const workers = env.RUN_WORKERS ? startWorkers() : null;

async function shutdown(signal: string): Promise<void> {
    logger.info({ signal }, "shutdown requested");

    // If anything hangs, force quit after 10 seconds.
    setTimeout(() => {
        logger.error("forced shutdown after timeout");
        process.exit(1);
    }, 10_000).unref();

    try {
        await gateway.close(); // 1) tell WebSocket clients "going away" and clean up presence
        await workers?.close(); // finish jobs in progress, stop the relay
        await closeBullConnection();
        await new Promise<void>((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve())); // 2) finish in-flight HTTP requests
        });
        await pool.end(); // 3) database
        await closeRedis(); // 4) redis
        logger.info("server closed cleanly");
        process.exit(0);
    } catch (err) {
        logger.error({ err }, "error during shutdown");
        process.exit(1);
    }
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

process.on("unhandledRejection", (reason) => {
    logger.fatal({ reason }, "unhandled promise rejection");
    process.exit(1);
});
process.on("uncaughtException", (err) => {
    logger.fatal({ err }, "uncaught exception");
    process.exit(1);
});
