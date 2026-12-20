import { Router } from "express";
import { IdParamSchema, PageQuerySchema } from "@flowboard/shared";
import { parseOrThrow } from "../../lib/validate";
import { authenticate, getAuth } from "../../middleware/authenticate";
import { listActivity } from "./activity.service";

// Mounted under /boards (after the Phase 2 boards router).
export const boardActivityRouter = Router();
boardActivityRouter.use(authenticate);

boardActivityRouter.get("/:id/activity", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const query = parseOrThrow(PageQuerySchema, req.query);
    res.status(200).json(await listActivity(getAuth(req).userId, id, query));
});
