import { Router } from "express";
import {
    IdParamSchema,
    MoveCardSchema,
    SetCardAssigneesSchema,
    SetCardLabelsSchema,
    UpdateCardSchema,
} from "@flowboard/shared";
import { parseOrThrow } from "../../lib/validate";
import { authenticate, getAuth } from "../../middleware/authenticate";
import * as cardsService from "./cards.service";

export const cardsRouter = Router();
cardsRouter.use(authenticate);

// GET /cards/:id
cardsRouter.get("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const card = await cardsService.getCard(getAuth(req).userId, id);
    res.status(200).json({ card });
});

// PATCH /cards/:id   { version, title?, description?, dueAt? }
cardsRouter.patch("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(UpdateCardSchema, req.body);
    const card = await cardsService.updateCard(getAuth(req).userId, id, input);
    res.status(200).json({ card });
});

// POST /cards/:id/move   { listId, prevCardId }
cardsRouter.post("/:id/move", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(MoveCardSchema, req.body);
    const card = await cardsService.moveCard(getAuth(req).userId, id, input);
    res.status(200).json({ card });
});

// DELETE /cards/:id
cardsRouter.delete("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    await cardsService.deleteCard(getAuth(req).userId, id);
    res.status(204).end();
});

// PUT /cards/:id/labels   { labelIds: [...] }
cardsRouter.put("/:id/labels", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const { labelIds } = parseOrThrow(SetCardLabelsSchema, req.body);
    const card = await cardsService.setCardLabels(getAuth(req).userId, id, labelIds);
    res.status(200).json({ card });
});

// PUT /cards/:id/assignees   { userIds: [...] }
cardsRouter.put("/:id/assignees", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const { userIds } = parseOrThrow(SetCardAssigneesSchema, req.body);
    const card = await cardsService.setCardAssignees(getAuth(req).userId, id, userIds);
    res.status(200).json({ card });
});
