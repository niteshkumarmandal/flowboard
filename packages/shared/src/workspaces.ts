import { z } from "zod";
import { EmailSchema, TokenSchema } from "./auth";

// The three roles.
export const RoleSchema = z.enum(["owner", "member", "viewer"]);
export type Role = z.infer<typeof RoleSchema>;

export const IdParamSchema = z.object({ id: z.uuid() });

export const CreateWorkspaceSchema = z.object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(60),
});

export const CreateInviteSchema = z.object({
    email: EmailSchema,
    role: z.enum(["member", "viewer"]).default("member"),
});

export const AcceptInviteSchema = z.object({ token: TokenSchema });

export const WorkspaceSummarySchema = z.object({
    id: z.uuid(),
    name: z.string(),
    slug: z.string(),
    role: RoleSchema,
    createdAt: z.string(),
});

export const MemberSchema = z.object({
    userId: z.uuid(),
    name: z.string(),
    email: z.string(),
    role: RoleSchema,
    joinedAt: z.string(),
});

export type CreateWorkspaceInput = z.infer<typeof CreateWorkspaceSchema>;
export type CreateInviteInput = z.infer<typeof CreateInviteSchema>;
export type WorkspaceSummary = z.infer<typeof WorkspaceSummarySchema>;
export type Member = z.infer<typeof MemberSchema>;
