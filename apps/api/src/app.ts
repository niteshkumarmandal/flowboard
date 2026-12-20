import { randomUUID } from "node:crypto";
import cookieParser from "cookie-parser";
import express from "express";
import pinoHttp from "pino-http";
import { logger } from "./lib/logger";
import { errorHandler } from "./middleware/error-handler";
import { notFoundHandler } from "./middleware/not-found";
import { authRouter } from "./modules/auth/auth.routes";
import {
    boardsRouter,
    labelsRouter,
    listsRouter,
    workspaceBoardsRouter,
} from "./modules/boards/boards.routes";
import { cardsRouter } from "./modules/cards/cards.routes";
import { invitesRouter, workspacesRouter } from "./modules/workspaces/workspaces.routes";
import { docsRouter } from "./routes/docs.routes";
import { healthRouter } from "./routes/health.routes";
import { requestContextMiddleware } from "./middleware/request-context";
import { realtimeRouter } from "./routes/realtime.routes";
import { boardActivityRouter } from "./modules/activity/activity.routes";
import { cardCommentsRouter, commentsRouter } from "./modules/comments/comments.routes";
import { notificationsRouter } from "./modules/notifications/notifications.routes";

export function createApp() {
    const app = express();
    app.disable("x-powered-by");

    //  Request logging + request ID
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

    //  Body + cookie parsing
    app.use(express.json({ limit: "100kb" }));
    app.use(cookieParser());
    // Opens a per-request "context" (client id, later the user) that services can read
    // without being passed it: this is how published events know who caused them.
    app.use(requestContextMiddleware);

    //  Routes
    app.use(healthRouter);
    app.use(docsRouter);
    app.use("/auth", authRouter);
    app.use("/workspaces", workspacesRouter);
    app.use("/workspaces", workspaceBoardsRouter); // /workspaces/:id/boards
    app.use("/invites", invitesRouter);
    app.use("/boards", boardsRouter);
    app.use("/lists", listsRouter);
    app.use("/cards", cardsRouter);
    app.use("/labels", labelsRouter);
    app.use("/realtime", realtimeRouter);
    app.use("/cards", cardCommentsRouter); // /cards/:id/comments (after the Phase 2 cardsRouter)
    app.use("/comments", commentsRouter);
    app.use("/boards", boardActivityRouter); // /boards/:id/activity (after the Phase 2 boardsRouter)
    app.use("/notifications", notificationsRouter);

    //  Nothing matched => 404 JSON
    app.use(notFoundHandler);

    //  Errors. MUST be last.
    app.use(errorHandler);

    return app;
}
