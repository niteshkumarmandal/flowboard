import { useId, type ComponentPropsWithRef } from "react";
import { cn } from "@/lib/cn";

type TextareaProps = ComponentPropsWithRef<"textarea"> & {
    label: string;
    error?: string;
};

export function Textarea({ label, error, id, className, ...rest }: TextareaProps) {
    const generatedId = useId();
    const textareaId = id ?? generatedId;
    const errorId = `${textareaId}-error`;

    return (
        <div className="space-y-1">
            <label htmlFor={textareaId} className="block text-sm font-medium text-slate-700">
                {label}
            </label>
            <textarea
                id={textareaId}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                className={cn(
                    "block w-full rounded-md border bg-white px-3 py-2 text-sm shadow-sm",
                    "focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-100",
                    error ? "border-red-500" : "border-slate-300",
                    className,
                )}
                {...rest}
            />
            {error && (
                <p id={errorId} role="alert" className="text-sm text-red-600">
                    {error}
                </p>
            )}
        </div>
    );
}
