import { cn } from "@/lib/cn";
import { useRealtimeStatus } from "./RealtimeProvider";

export function ConnectionBadge() {
    const status = useRealtimeStatus();

    const live = status === "open";
    const label = live
        ? "Live"
        : status === "closed" || status === "idle"
          ? "Offline"
          : "Reconnecting...";

    return (
        <span
            role="status" // a polite live region: screen readers announce changes
            className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs",
                live ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800",
            )}
        >
            <span
                className={cn("h-1.5 w-1.5 rounded-full", live ? "bg-emerald-500" : "bg-amber-500")}
                aria-hidden
            />
            {label}
        </span>
    );
}
