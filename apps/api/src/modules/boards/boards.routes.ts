import { Router } from "express";
import {
    CreateBoardSchema,
    CreateLabelSchema,
    CreateListSchema,
    CreateCardSchema,
    IdParamSchema,
    ListBoardsQuerySchema,
    MoveListSchema,
    UpdateBoardSchema,
    UpdateLabelSchema,
    UpdateListSchema,
} from "@flowboard/shared";
import { parseOrThrow } from "../../lib/validate";
import { authenticate, getAuth } from "../../middleware/authenticate";
import * as cardsService from "../cards/cards.service";
import * as boardsService from "./boards.service";
import * as labelsService from "./labels.service";
import * as listsService from "./lists.service";

// =====================================================================
// /workspaces/:id/boards   (boards INSIDE a workspace)
// =====================================================================
export const workspaceBoardsRouter = Router();
workspaceBoardsRouter.use(authenticate);

// GET /workspaces/:id/boards?limit=20&cursor=...&archived=false
workspaceBoardsRouter.get("/:id/boards", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const query = parseOrThrow(ListBoardsQuerySchema, req.query);
    const page = await boardsService.listBoards(getAuth(req).userId, id, query);
    res.status(200).json(page); // { items: [...], nextCursor: "..." | null }
});

// POST /workspaces/:id/boards
workspaceBoardsRouter.post("/:id/boards", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(CreateBoardSchema, req.body);
    const board = await boardsService.createBoard(getAuth(req).userId, id, input);
    res.status(201).json({ board });
});

// =====================================================================
// /boards
// =====================================================================
export const boardsRouter = Router();
boardsRouter.use(authenticate);

// GET /boards/:id  -> lists, cards, labels, my role
boardsRouter.get("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const detail = await boardsService.getBoardDetail(getAuth(req).userId, id);
    res.status(200).json(detail);
});

// PATCH /boards/:id
boardsRouter.patch("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(UpdateBoardSchema, req.body);
    const board = await boardsService.updateBoard(getAuth(req).userId, id, input);
    res.status(200).json({ board });
});

// DELETE /boards/:id
boardsRouter.delete("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    await boardsService.deleteBoard(getAuth(req).userId, id);
    res.status(204).end();
});

// POST /boards/:id/lists
boardsRouter.post("/:id/lists", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(CreateListSchema, req.body);
    const list = await listsService.createList(getAuth(req).userId, id, input);
    res.status(201).json({ list });
});

// POST /boards/:id/labels
boardsRouter.post("/:id/labels", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(CreateLabelSchema, req.body);
    const label = await labelsService.createLabel(getAuth(req).userId, id, input);
    res.status(201).json({ label });
});

// =====================================================================
// /lists
// =====================================================================
export const listsRouter = Router();
listsRouter.use(authenticate);

// PATCH /lists/:id  (rename)
listsRouter.patch("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(UpdateListSchema, req.body);
    const list = await listsService.renameList(getAuth(req).userId, id, input);
    res.status(200).json({ list });
});

// POST /lists/:id/move  { prevListId }
listsRouter.post("/:id/move", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(MoveListSchema, req.body);
    const list = await listsService.moveList(getAuth(req).userId, id, input);
    res.status(200).json({ list });
});

// DELETE /lists/:id
listsRouter.delete("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    await listsService.deleteList(getAuth(req).userId, id);
    res.status(204).end();
});

// POST /lists/:id/cards  (cards are created INSIDE a list)
listsRouter.post("/:id/cards", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(CreateCardSchema, req.body);
    const card = await cardsService.createCard(getAuth(req).userId, id, input);
    res.status(201).json({ card });
});

// =====================================================================
// /labels
// =====================================================================
export const labelsRouter = Router();
labelsRouter.use(authenticate);

labelsRouter.patch("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(UpdateLabelSchema, req.body);
    const label = await labelsService.updateLabel(getAuth(req).userId, id, input);
    res.status(200).json({ label });
});

labelsRouter.delete("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    await labelsService.deleteLabel(getAuth(req).userId, id);
    res.status(204).end();
});
