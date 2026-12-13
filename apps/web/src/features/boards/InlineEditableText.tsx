import { useState } from "react";
import { cn } from "@/lib/cn";

export function InlineEditableText({
    value,
    onSave,
    disabled = false,
    className,
}: {
    value: string;
    onSave: (next: string) => Promise<void> | void;
    disabled?: boolean;
    className?: string;
}) {
    const [editing, setEditing] = useState(false);

    // Read-only users just see the text.
    if (disabled) return <span className={className}>{value}</span>;

    if (!editing) {
        return (
            <button
                type="button"
                onClick={() => setEditing(true)}
                className={cn("rounded px-1 text-left hover:bg-slate-200", className)}
                title="Click to rename"
            >
                {value}
            </button>
        );
    }

    const finish = async (raw: string) => {
        const next = raw.trim();
        setEditing(false);
        if (next !== "" && next !== value) await onSave(next); // save only real changes
    };

    return (
        <input
            autoFocus
            defaultValue={value}
            aria-label="Edit title"
            maxLength={80}
            className={cn("w-full rounded border border-indigo-500 px-1", className)}
            onBlur={(event) => void finish(event.target.value)}
            onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur(); // blur triggers the save
                if (event.key === "Escape") setEditing(false); // cancel
            }}
        />
    );
}
