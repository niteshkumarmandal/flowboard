import { useMe } from "@/features/auth/AuthProvider";
import { useMembers } from "@/features/workspaces/hooks";

const MAX_SHOWN = 5;

function initials(name: string): string {
    return name
        .split(/\s+/)
        .map((part) => part[0] ?? "")
        .join("")
        .slice(0, 2)
        .toUpperCase();
}

export function PresenceBar({ userIds, workspaceId }: { userIds: string[]; workspaceId: string }) {
    const me = useMe();
    const members = useMembers(workspaceId);

    const others = userIds.filter((id) => id !== me.data?.id); // do not show yourself
    if (others.length === 0) return null;

    const nameById = new Map((members.data ?? []).map((member) => [member.userId, member.name]));
    const shown = others.slice(0, MAX_SHOWN);
    const names = others.map((id) => nameById.get(id) ?? "Someone").join(", ");

    return (
        <div className="flex items-center gap-1">
            {shown.map((id) => {
                const name = nameById.get(id) ?? "Someone";
                return (
                    <span
                        key={id}
                        title={name}
                        aria-hidden
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-100 text-xs font-medium text-indigo-700"
                    >
                        {initials(name)}
                    </span>
                );
            })}
            {others.length > shown.length && (
                <span className="text-xs text-slate-500">+{others.length - shown.length}</span>
            )}
            {/* Screen readers get the names as text. */}
            <span className="sr-only">Also viewing this board: {names}</span>
        </div>
    );
}
