import { randomUUID } from "node:crypto";
import express from "express";
import pinoHttp from "pino-http";
import { logger } from "./lib/logger";
import { healthRouter } from "./routes/health.routes";
import { notFoundHandler } from "./middleware/not-found";
import { errorHandler } from "./middleware/error-handler";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");

  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader("x-request-id", id);
        return id;
      },
    }),
  );

  app.use(express.json({ limit: "100kb" }));

  app.use(healthRouter);

  app.use(notFoundHandler);

  app.use(errorHandler);

  return app;
}
