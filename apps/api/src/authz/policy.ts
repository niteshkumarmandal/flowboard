import type { Role } from "@flowboard/shared";
import { forbidden } from "../lib/errors";

// Every action anyone can attempt. Format: "<thing>:<verb>".
export type Action =
    | "workspace:read"
    | "workspace:update"
    | "member:read"
    | "member:invite"
    | "board:read"
    | "board:write"
    | "board:delete" // create/edit/delete boards, lists and cards
    | "comment:write"
    | "comment:moderate"; // delete other people's comments (owner only)

// The permission table. Read it like a menu.
// ReadonlySet = a collection we promise never to change after creation.
const permissions: Record<Role, ReadonlySet<Action>> = {
    // Owners can do everything.
    owner: new Set<Action>([
        "workspace:read",
        "workspace:update",
        "member:read",
        "member:invite",
        "board:read",
        "board:write",
        "comment:write",
        "board:delete",
        "comment:moderate",
    ]),

    // Members can read and collaborate, but cannot manage the workspace or invite.
    member: new Set<Action>([
        "workspace:read",
        "member:read",
        "board:read",
        "board:write",
        "comment:write",
    ]),

    // Viewers can only look.
    viewer: new Set<Action>(["workspace:read", "member:read", "board:read"]),
};

// Question form: returns true or false.
export function can(role: Role, action: Action): boolean {
    return permissions[role].has(action);
}

// Command form: does nothing if allowed, throws 403 if not.
// Handlers/services use this so "forgetting the check" is the only possible mistake,
// and it is easy to spot in a code review.
export function assertCan(role: Role, action: Action): void {
    if (!can(role, action)) {
        throw forbidden();
    }
}
