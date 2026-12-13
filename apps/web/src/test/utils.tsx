import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { createQueryClient } from "@/lib/queryClient";
import { ToastProvider } from "@/ui/Toast";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";

export const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export const authResponse = (accessToken: string) => ({
    accessToken,
    user: {
        id: "00000000-0000-4000-8000-000000000000",
        email: "asha@example.com",
        name: "Asha",
        emailVerified: true,
    },
});

export const apiError = (code: string, message: string) => ({ error: { code, message } });

interface FakeRequest {
    url: string;
    method: string;
    headers: Headers;
    body: unknown;
}
type Handler = (request: FakeRequest) => Response | Promise<Response>;

// handlers keys look like "POST /api/auth/refresh"
export function mockFetch(handlers: Record<string, Handler>) {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? "GET").toUpperCase();
        const path = url.split("?")[0];
        const handler = handlers[`${method} ${path}`];
        if (!handler) throw new Error(`Unexpected request: ${method} ${url}`);

        const body =
            typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
        return handler({ url, method, headers: new Headers(init?.headers), body });
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
}

// Render with every provider the real app has (but a MemoryRouter and a fresh cache).
export function renderWithProviders(ui: ReactElement, { route = "/" }: { route?: string } = {}) {
    return render(
        <QueryClientProvider client={createQueryClient()}>
            <ToastProvider>
                <AuthProvider>
                    <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
                </AuthProvider>
            </ToastProvider>
        </QueryClientProvider>,
    );
}

// A wrapper for renderHook: the providers a hook needs, using ourt query client (so a test can pre-fill and inspect the cache).
export function createWrapper(client: QueryClient) {
    return function Wrapper({ children }: { children: ReactNode }) {
        return (
            <QueryClientProvider client={client}>
                <ToastProvider>{children}</ToastProvider>
            </QueryClientProvider>
        );
    };
}
