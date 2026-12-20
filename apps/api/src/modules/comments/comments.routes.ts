import { Router } from "express";
import {
    CreateCommentSchema,
    IdParamSchema,
    PageQuerySchema,
    UpdateCommentSchema,
} from "@flowboard/shared";
import { parseOrThrow } from "../../lib/validate";
import { authenticate, getAuth } from "../../middleware/authenticate";
import { commentLimiter } from "../../middleware/rate-limit";
import * as commentsService from "./comments.service";

// /cards/:id/comments
export const cardCommentsRouter = Router();
cardCommentsRouter.use(authenticate);

cardCommentsRouter.get("/:id/comments", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const query = parseOrThrow(PageQuerySchema, req.query);
    res.status(200).json(await commentsService.listComments(getAuth(req).userId, id, query));
});

cardCommentsRouter.post("/:id/comments", commentLimiter, async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const { body } = parseOrThrow(CreateCommentSchema, req.body);
    const comment = await commentsService.createComment(getAuth(req).userId, id, body);
    res.status(201).json({ comment });
});

// /comments/:id
export const commentsRouter = Router();
commentsRouter.use(authenticate);

commentsRouter.patch("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const { body } = parseOrThrow(UpdateCommentSchema, req.body);
    const comment = await commentsService.updateComment(getAuth(req).userId, id, body);
    res.status(200).json({ comment });
});

commentsRouter.delete("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    await commentsService.deleteComment(getAuth(req).userId, id);
    res.status(204).end();
});
