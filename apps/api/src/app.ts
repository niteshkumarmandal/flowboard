import { randomUUID } from "node:crypto";
import cookieParser from "cookie-parser";
import express from "express";
import pinoHttp from "pino-http";
import { logger } from "./lib/logger";
import { errorHandler } from "./middleware/error-handler";
import { notFoundHandler } from "./middleware/not-found";
import { authRouter } from "./modules/auth/auth.routes";
import { invitesRouter, workspacesRouter } from "./modules/workspaces/workspaces.routes";
import { healthRouter } from "./routes/health.routes";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");

  // 1) Request logging + request ID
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

  // 2) Parse JSON bodies (with a size cap)
  app.use(express.json({ limit: "100kb" }));

  // 3) Parse cookies into req.cookies (needed for the refresh token)
  app.use(cookieParser());

  // 4) Routes
  app.use(healthRouter);
  app.use("/auth", authRouter);
  app.use("/workspaces", workspacesRouter);
  app.use("/invites", invitesRouter);

  // 5) Nothing matched => 404 JSON
  app.use(notFoundHandler);

  // 6) Any thrown error ends up here. MUST be last.
  app.use(errorHandler);

  return app;
}
