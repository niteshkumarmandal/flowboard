import { and, asc, eq, gt, isNull } from "drizzle-orm";
import type { CreateInviteInput, Member, Role, WorkspaceSummary } from "@flowboard/shared";
import { INVITE_TTL_DAYS } from "../../config/constants";
import { env } from "../../config/env";
import { db } from "../../db/client";
import { invites, memberships, users, workspaces, type Workspace } from "../../db/schema";
import { assertCan } from "../../authz/policy";
import { AppError, conflict, forbidden, notFound } from "../../lib/errors";
import { enqueueEmail } from "../../jobs/queues";
import { makeSlug } from "../../lib/slug";
import { addDays } from "../../lib/time";
import { generateOpaqueToken, hashToken } from "../../lib/tokens";

// Build the API shape from a database row + the caller's role.
function toSummary(workspace: Workspace, role: Role): WorkspaceSummary {
    return {
        id: workspace.id,
        name: workspace.name,
        slug: workspace.slug,
        role,
        createdAt: workspace.createdAt.toISOString(),
    };
}

// ---------------------------------------------------------
// THE multi-tenancy gate. Returns the caller's role in the workspace,
// or throws 404 if they are not a member (or it does not exist).
// Almost every function below starts by calling this.
// ---------------------------------------------------------
export async function requireMembership(userId: string, workspaceId: string): Promise<Role> {
    const [row] = await db
        .select({ role: memberships.role })
        .from(memberships)
        .where(and(eq(memberships.userId, userId), eq(memberships.workspaceId, workspaceId)))
        .limit(1);

    // 404 (not 403) so non-members cannot even learn that the workspace exists.
    if (!row) throw notFound("Workspace not found");
    return row.role;
}

// ------------------------------------------------------
// CREATE
// ------------------------------------------------------
export async function createWorkspace(userId: string, name: string): Promise<WorkspaceSummary> {
    // Transaction: the workspace and its owner-membership are created together or not at all.
    return db.transaction(async (tx) => {
        const [workspace] = await tx
            .insert(workspaces)
            .values({ name, slug: makeSlug(name), ownerId: userId })
            .returning();
        if (!workspace) throw new Error("Insert returned no row");

        await tx.insert(memberships).values({ userId, workspaceId: workspace.id, role: "owner" });

        return toSummary(workspace, "owner");
    });
}

// ---------------------------------------------------------
// LIST MINE
// ---------------------------------------------------------
export async function listMyWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
    // Start from memberships (rows that belong to ME), then JOIN to get workspace details.
    // Because we begin with "my memberships", other people's workspaces can never appear.
    const rows = await db
        .select({ workspace: workspaces, role: memberships.role })
        .from(memberships)
        .innerJoin(workspaces, eq(memberships.workspaceId, workspaces.id))
        .where(eq(memberships.userId, userId))
        .orderBy(asc(workspaces.createdAt));

    return rows.map((row) => toSummary(row.workspace, row.role));
}

// ---------------------------------------------------------
// GET ONE
// ---------------------------------------------------------
export async function getWorkspace(userId: string, workspaceId: string): Promise<WorkspaceSummary> {
    const role = await requireMembership(userId, workspaceId);
    assertCan(role, "workspace:read");

    const [workspace] = await db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1);
    if (!workspace) throw notFound("Workspace not found");

    return toSummary(workspace, role);
}

// ---------------------------------------------------------
// LIST MEMBERS
// ---------------------------------------------------------
export async function listMembers(userId: string, workspaceId: string): Promise<Member[]> {
    const role = await requireMembership(userId, workspaceId);
    assertCan(role, "member:read");

    const rows = await db
        .select({
            userId: users.id,
            name: users.name,
            email: users.email,
            role: memberships.role,
            joinedAt: memberships.createdAt,
        })
        .from(memberships)
        .innerJoin(users, eq(memberships.userId, users.id))
        .where(eq(memberships.workspaceId, workspaceId))
        .orderBy(asc(memberships.createdAt));

    return rows.map((row) => ({ ...row, joinedAt: row.joinedAt.toISOString() }));
}

// ---------------------------------------------------------------
// CREATE INVITE
// ---------------------------------------------------------------
export interface InviteSummary {
    id: string;
    email: string;
    role: Role;
    expiresAt: string;
}

export async function createInvite(
    actorId: string,
    workspaceId: string,
    input: CreateInviteInput,
): Promise<InviteSummary> {
    // 1) Is the actor in this workspace, and may their role invite people?
    const actorRole = await requireMembership(actorId, workspaceId);
    assertCan(actorRole, "member:invite");

    // 2) Is the target already a member? (Look up by email, joined with memberships.)
    const [alreadyMember] = await db
        .select({ id: users.id })
        .from(users)
        .innerJoin(memberships, eq(memberships.userId, users.id))
        .where(and(eq(users.email, input.email), eq(memberships.workspaceId, workspaceId)))
        .limit(1);
    if (alreadyMember) throw conflict("That person is already a member", "ALREADY_MEMBER");

    // 3) Need the workspace name for the email text.
    const [workspace] = await db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1);
    if (!workspace) throw notFound("Workspace not found");

    // 4) Create the invite. Re-inviting the same email replaces the old pending invite
    //    (so only the NEWEST link works).
    const rawToken = generateOpaqueToken();
    const invite = await db.transaction(async (tx) => {
        await tx
            .delete(invites)
            .where(
                and(
                    eq(invites.workspaceId, workspaceId),
                    eq(invites.email, input.email),
                    isNull(invites.acceptedAt),
                ),
            );

        const [row] = await tx
            .insert(invites)
            .values({
                workspaceId,
                email: input.email,
                role: input.role,
                tokenHash: hashToken(rawToken), // hash only
                invitedBy: actorId,
                expiresAt: addDays(new Date(), INVITE_TTL_DAYS),
            })
            .returning();
        if (!row) throw new Error("Insert returned no row");
        return row;
    });

    // 5) Email the link AFTER the commit. Here we do NOT swallow mail errors:
    //    the inviter should know if the email could not be sent.
    const link = `${env.APP_URL}/invites/accept?token=${rawToken}`;
    await enqueueEmail({
        to: input.email,
        subject: `You are invited to join ${workspace.name} on Flowboard`,
        text: `You have been invited to join "${workspace.name}" as ${input.role}.\n\nAccept the invitation:\n${link}\n\nThe link expires in ${INVITE_TTL_DAYS} days. You must sign in with this email address (${input.email}).\n`,
    });

    return {
        id: invite.id,
        email: invite.email,
        role: invite.role,
        expiresAt: invite.expiresAt.toISOString(),
    };
}

// ---------------------------------------------------------
// ACCEPT INVITE
// ---------------------------------------------------------
export async function acceptInvite(userId: string, rawToken: string): Promise<WorkspaceSummary> {
    return db.transaction(async (tx) => {
        // 1) Find a live invite for this token.
        const [invite] = await tx
            .select()
            .from(invites)
            .where(
                and(
                    eq(invites.tokenHash, hashToken(rawToken)),
                    isNull(invites.acceptedAt),
                    gt(invites.expiresAt, new Date()),
                ),
            )
            .limit(1);
        if (!invite) {
            throw new AppError(400, "INVALID_TOKEN", "This invitation is invalid or has expired");
        }

        // 2) The invite is for ONE email. Only that (verified) account may accept it.
        //    We check BEFORE consuming, so a wrong person cannot burn the invite.
        const [user] = await tx.select().from(users).where(eq(users.id, userId)).limit(1);
        if (!user || user.emailVerifiedAt === null || user.email !== invite.email) {
            throw forbidden("This invitation was sent to a different email address");
        }

        // 3) ATOMIC CLAIM (same trick as refresh tokens): only one request can win.
        const claimed = await tx
            .update(invites)
            .set({ acceptedAt: new Date() })
            .where(and(eq(invites.id, invite.id), isNull(invites.acceptedAt)))
            .returning({ id: invites.id });
        if (claimed.length === 0) {
            throw new AppError(400, "INVALID_TOKEN", "This invitation is invalid or has expired");
        }

        // 4) Add the membership. onConflictDoNothing = if they are somehow already a member,
        //    keep the existing row instead of crashing.
        await tx
            .insert(memberships)
            .values({ userId, workspaceId: invite.workspaceId, role: invite.role })
            .onConflictDoNothing();

        // 5) Return the workspace from the user's point of view (their ACTUAL role).
        const [row] = await tx
            .select({ workspace: workspaces, role: memberships.role })
            .from(memberships)
            .innerJoin(workspaces, eq(memberships.workspaceId, workspaces.id))
            .where(
                and(
                    eq(memberships.userId, userId),
                    eq(memberships.workspaceId, invite.workspaceId),
                ),
            )
            .limit(1);
        if (!row) throw new Error("Membership missing after accepting invite");

        return toSummary(row.workspace, row.role);
    });
}
