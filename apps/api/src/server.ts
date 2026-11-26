import { env } from "./config/env";
import { logger } from "./lib/logger";
import { createApp } from "./app";

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, nodeEnv: env.NODE_ENV }, "API listeninig");
});

function shutdown(signal: string): void {
  logger.info({ signal }, "shutdown requested");

  // Stop taking new connections; the callback runs when existing ones finish.
  server.close((err) => {
    if (err) {
      logger.error({ err }, "error while closing server");
      process.exit(1);
    }
    logger.info("server closed cleanly");
    process.exit(0);
  });

  // Safety timer: if something hangs, force  quit after 10 seconds.
  // .unref() means this timer alone won't keep the process alive.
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
