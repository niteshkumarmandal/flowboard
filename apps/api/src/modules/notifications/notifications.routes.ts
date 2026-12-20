import { Router } from "express";
import { IdParamSchema, NotificationsQuerySchema } from "@flowboard/shared";
import { parseOrThrow } from "../../lib/validate";
import { authenticate, getAuth } from "../../middleware/authenticate";
import * as service from "./notifications.service";

export const notificationsRouter = Router();
notificationsRouter.use(authenticate);

// GET /notifications?limit=&cursor=&unread=true
notificationsRouter.get("/", async (req, res) => {
    const query = parseOrThrow(NotificationsQuerySchema, req.query);
    res.status(200).json(await service.listNotifications(getAuth(req).userId, query));
});

// GET /notifications/unread-count -> { count }
notificationsRouter.get("/unread-count", async (req, res) => {
    res.status(200).json({ count: await service.countUnread(getAuth(req).userId) });
});

// POST /notifications/read-all
notificationsRouter.post("/read-all", async (req, res) => {
    await service.markAllRead(getAuth(req).userId);
    res.status(204).end();
});

// POST /notifications/:id/read
notificationsRouter.post("/:id/read", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    await service.markRead(getAuth(req).userId, id);
    res.status(204).end();
});
