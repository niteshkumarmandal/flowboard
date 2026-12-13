import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { lazy, Suspense, type ReactNode } from "react";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { ToastProvider } from "@/ui/Toast";

// Only load the devtools in development. In production this is just "render nothing".
const Devtools = import.meta.env.DEV
    ? lazy(() =>
          import("@tanstack/react-query-devtools").then((m) => ({ default: m.ReactQueryDevtools })),
      )
    : () => null;

export function Providers({ client, children }: { client: QueryClient; children: ReactNode }) {
    return (
        <QueryClientProvider client={client}>
            <ToastProvider>
                <AuthProvider>{children}</AuthProvider>
            </ToastProvider>
            <Suspense fallback={null}>
                <Devtools buttonPosition="bottom-left" />
            </Suspense>
        </QueryClientProvider>
    );
}
