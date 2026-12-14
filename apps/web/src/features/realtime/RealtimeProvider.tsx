// apps/web/src/features/realtime/RealtimeProvider.tsx
import { TicketResponseSchema, WS_PATH } from "@flowboard/shared";
import {
    createContext,
    useContext,
    useEffect,
    useState,
    useSyncExternalStore,
    type ReactNode,
} from "react";
import { useAuth } from "@/features/auth/AuthProvider";
import { apiFetch } from "@/lib/http";
import { RealtimeClient, type ConnectionStatus } from "./RealtimeClient";

const RealtimeContext = createContext<RealtimeClient | null>(null);

// ws:// on http pages, wss:// on https pages. Goes through Vite's proxy at /api.
function buildUrl(ticket: string): string {
    const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${scheme}//${window.location.host}/api${WS_PATH}?ticket=${encodeURIComponent(ticket)}`;
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
    const { status } = useAuth();
    const [client, setClient] = useState<RealtimeClient | null>(null);

    useEffect(() => {
        if (status !== "authenticated") return; // not logged in: no connection

        const next = new RealtimeClient({
            getTicket: async () =>
                (
                    await apiFetch("/realtime/ticket", {
                        method: "POST",
                        schema: TicketResponseSchema,
                    })
                ).ticket,
            buildUrl,
        });
        next.connect();
        setClient(next);

        // Do not wait for the backoff timer when the network or the tab comes back.
        const onOnline = () => next.reconnectNow();
        const onVisible = () => {
            if (document.visibilityState === "visible") next.reconnectNow();
        };
        window.addEventListener("online", onOnline);
        document.addEventListener("visibilitychange", onVisible);

        return () => {
            window.removeEventListener("online", onOnline);
            document.removeEventListener("visibilitychange", onVisible);
            next.close(); // logout, or the provider unmounts
            setClient(null);
        };
    }, [status]);

    return <RealtimeContext.Provider value={client}>{children}</RealtimeContext.Provider>;
}

export function useRealtimeClient(): RealtimeClient | null {
    return useContext(RealtimeContext);
}

// Stable functions for "there is no client": useSyncExternalStore needs stable identities.
const noopSubscribe = (): (() => void) => () => undefined;
const idleSnapshot = (): ConnectionStatus => "idle";

export function useRealtimeStatus(): ConnectionStatus {
    const client = useRealtimeClient();
    return useSyncExternalStore(
        client ? client.onStatusChange : noopSubscribe,
        client ? client.getStatus : idleSnapshot,
    );
}
