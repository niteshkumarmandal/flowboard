import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

type ToastKind = "success" | "error" | "info";
interface ToastItem {
    id: number;
    kind: ToastKind;
    message: string;
}
interface ToastApi {
    success: (message: string) => void;
    error: (message: string) => void;
    info: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);
let nextToastId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
    const [toasts, setToasts] = useState<ToastItem[]>([]);

    const dismiss = useCallback((id: number) => {
        setToasts((current) => current.filter((t) => t.id !== id));
    }, []);

    const show = useCallback(
        (kind: ToastKind, message: string) => {
            const id = ++nextToastId;
            setToasts((current) => [...current, { id, kind, message }]);
            window.setTimeout(() => dismiss(id), 5000); // auto-hide after 5 seconds
        },
        [dismiss],
    );

    // useMemo: the SAME object every render, so consumers' effects do not re-run.
    const api = useMemo<ToastApi>(
        () => ({
            success: (message) => show("success", message),
            error: (message) => show("error", message),
            info: (message) => show("info", message),
        }),
        [show],
    );

    return (
        <ToastContext.Provider value={api}>
            {children}
            <div aria-live="polite" className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2">
                {toasts.map((toast) => (
                    <div
                        key={toast.id}
                        className={cn(
                            "max-w-sm rounded-md px-4 py-3 text-sm text-white shadow-lg",
                            toast.kind === "success" && "bg-emerald-600",
                            toast.kind === "error" && "bg-red-600",
                            toast.kind === "info" && "bg-slate-800",
                        )}
                    >
                        {toast.message}
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    );
}

export function useToast(): ToastApi {
    const context = useContext(ToastContext);
    if (!context) throw new Error("useToast must be used inside <ToastProvider>");
    return context;
}
