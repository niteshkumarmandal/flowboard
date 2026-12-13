import { MemberSchema, WorkspaceSummarySchema, type CreateWorkspaceInput } from "@flowboard/shared";
import { z } from "zod";
import { apiFetch } from "@/lib/http";

const WorkspacesResponse = z.object({ workspaces: z.array(WorkspaceSummarySchema) });
const WorkspaceResponse = z.object({ workspace: WorkspaceSummarySchema });
const MembersResponse = z.object({ members: z.array(MemberSchema) });

export const workspacesApi = {
    list: async () => (await apiFetch("/workspaces", { schema: WorkspacesResponse })).workspaces,

    create: async (input: CreateWorkspaceInput) =>
        (await apiFetch("/workspaces", { method: "POST", body: input, schema: WorkspaceResponse }))
            .workspace,

    members: async (workspaceId: string) =>
        (await apiFetch(`/workspaces/${workspaceId}/members`, { schema: MembersResponse })).members,

    acceptInvite: async (token: string) =>
        (
            await apiFetch("/invites/accept", {
                method: "POST",
                body: { token },
                schema: WorkspaceResponse,
            })
        ).workspace,
};
