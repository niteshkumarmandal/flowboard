import { cn } from "@/lib/cn";

// A grey pulsing rectangle. Give it the size of the thing it replaces.
export function Skeleton({ className }: { className?: string }) {
    return <div aria-hidden className={cn("animate-pulse rounded-md bg-slate-200", className)} />;
}
