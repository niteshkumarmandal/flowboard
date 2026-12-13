import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface ModalProps {
    open: boolean;
    onClose: () => void;
    title: string; // required: every dialog needs an accessible name
    children: ReactNode;
    size?: "md" | "lg";
}

export function Modal({ open, onClose, title, children, size = "md" }: ModalProps) {
    return (
        <Dialog.Root
            open={open}
            onOpenChange={(next) => {
                if (!next) onClose(); // Esc, click outside, or the X button
            }}
        >
            <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-900/50" />
                <Dialog.Content
                    aria-describedby={undefined}
                    className={cn(
                        "fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2",
                        "max-h-[90vh] overflow-y-auto rounded-lg bg-white p-6 shadow-xl",
                        size === "md" ? "max-w-md" : "max-w-2xl",
                    )}
                >
                    <div className="mb-4 flex items-start justify-between gap-4">
                        <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
                        <Dialog.Close
                            aria-label="Close"
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-500"
                        >
                            ✕
                        </Dialog.Close>
                    </div>
                    {children}
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
