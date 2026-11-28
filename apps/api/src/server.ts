import { env } from "./config/env";
import { logger } from "./lib/logger";
import { createApp } from "./app";
import { pool } from "./db/client";

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, nodeEnv: env.NODE_ENV }, "API listening");
});

function shutdown(signal: string): void {
  logger.info({ signal }, "shutdown requested");

  // 1) Stop accepting new connections; wait for in-flight requests.
  server.close(async (err) => {
    if (err) {
      logger.error({ err }, "error while closing server");
      process.exit(1);
    }

    // 2) Only now is it safe to close the database connections.
    try {
      await pool.end();
    } catch (poolErr) {
      logger.error({ err: poolErr }, "error while closing database pool");
    }

    logger.info("server closed cleanly");
    process.exit(0);
  });

  setTimeout(() => {
    logger.error("forced shutdown after timeout");
    process.exit(1);
  }, 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

process.on("unhandledRejection", (reason) => {
  logger.fatal({ reason }, "unhandled promise rejection");
  process.exit(1);
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "uncaught exception");
  process.exit(1);
});
