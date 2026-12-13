import { Router } from "express";
import {
    AcceptInviteSchema,
    CreateInviteSchema,
    CreateWorkspaceSchema,
    IdParamSchema,
} from "@flowboard/shared";
import { parseOrThrow } from "../../lib/validate";
import { authenticate, getAuth } from "../../middleware/authenticate";
import { requireVerifiedEmail } from "../../middleware/require-verified-email";
import * as workspacesService from "./workspaces.service";

// =============== /workspaces ===============
export const workspacesRouter = Router();

// Everything below needs a logged-in user.
workspacesRouter.use(authenticate);

// GET /workspaces  -> the workspaces I belong to
workspacesRouter.get("/", async (req, res) => {
    const workspaces = await workspacesService.listMyWorkspaces(getAuth(req).userId);
    res.status(200).json({ workspaces });
});

// POST /workspaces  -> create one (I become owner). Must have a verified email.
workspacesRouter.post("/", requireVerifiedEmail, async (req, res) => {
    const { name } = parseOrThrow(CreateWorkspaceSchema, req.body);
    const workspace = await workspacesService.createWorkspace(getAuth(req).userId, name);
    res.status(201).json({ workspace });
});

// GET /workspaces/:id
workspacesRouter.get("/:id", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params); // must be a UUID
    const workspace = await workspacesService.getWorkspace(getAuth(req).userId, id);
    res.status(200).json({ workspace });
});

// GET /workspaces/:id/members
workspacesRouter.get("/:id/members", async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const members = await workspacesService.listMembers(getAuth(req).userId, id);
    res.status(200).json({ members });
});

// POST /workspaces/:id/invites  (owners only; the policy check is in the service)
workspacesRouter.post("/:id/invites", requireVerifiedEmail, async (req, res) => {
    const { id } = parseOrThrow(IdParamSchema, req.params);
    const input = parseOrThrow(CreateInviteSchema, req.body);
    const invite = await workspacesService.createInvite(getAuth(req).userId, id, input);
    res.status(201).json({ invite });
});

// =============== /invites ===============
export const invitesRouter = Router();
invitesRouter.use(authenticate);

// POST /invites/accept  { token }
// Verified email required: the invite is tied to an email address, so that address
// must be PROVEN to belong to this account.
invitesRouter.post("/accept", requireVerifiedEmail, async (req, res) => {
    const { token } = parseOrThrow(AcceptInviteSchema, req.body);
    const workspace = await workspacesService.acceptInvite(getAuth(req).userId, token);
    res.status(200).json({ workspace });
});
