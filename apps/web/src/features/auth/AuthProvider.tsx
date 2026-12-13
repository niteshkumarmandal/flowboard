import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from "react";
import type { LoginInput, SignupInput } from "@flowboard/shared";
import { refreshSession } from "@/lib/http";
import { queryKeys } from "@/lib/queryKeys";
import { onSessionExpired, setAccessToken } from "@/lib/tokenStore";
import { useToast } from "@/ui/Toast";
import { authApi } from "./api";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
    status: AuthStatus;
    login: (input: LoginInput) => Promise<void>;
    signup: (input: SignupInput) => Promise<void>;
    logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const queryClient = useQueryClient();
    const toast = useToast();
    const [status, setStatus] = useState<AuthStatus>("loading");

    // 1) STARTUP: try to restore a session from the httpOnly cookie.
    useEffect(() => {
        let cancelled = false;

        refreshSession()
            .then((result) => {
                if (cancelled) return;
                queryClient.setQueryData(queryKeys.me, result.user); // seed the cache: no extra request
                setStatus("authenticated");
            })
            .catch(() => {
                if (!cancelled) setStatus("unauthenticated"); // no valid session
            });

        return () => {
            cancelled = true; // ignore results if this effect run was discarded (StrictMode)
        };
    }, [queryClient]);

    // 2) EXPIRY: http.ts reports "the session is dead, refresh failed".
    useEffect(() => {
        return onSessionExpired(() => {
            queryClient.clear();
            setStatus("unauthenticated");
            toast.info("Your session expired. Please sign in again.");
        });
    }, [queryClient, toast]);

    const login = useCallback(
        async (input: LoginInput) => {
            const result = await authApi.login(input);
            setAccessToken(result.accessToken);
            queryClient.setQueryData(queryKeys.me, result.user);
            setStatus("authenticated");
        },
        [queryClient],
    );

    const signup = useCallback(
        async (input: SignupInput) => {
            const result = await authApi.signup(input);
            setAccessToken(result.accessToken);
            queryClient.setQueryData(queryKeys.me, result.user);
            setStatus("authenticated");
        },
        [queryClient],
    );

    const logout = useCallback(async () => {
        try {
            await authApi.logout(); // tells the server to revoke the session
        } catch {
            // Even if the network call fails, we still log out locally.
        }
        setAccessToken(null);
        queryClient.clear(); // forget ALL cached data of this user
        setStatus("unauthenticated");
    }, [queryClient]);

    const value = useMemo(
        () => ({ status, login, signup, logout }),
        [status, login, signup, logout],
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
    const context = useContext(AuthContext);
    if (!context) throw new Error("useAuth must be used inside <AuthProvider>");
    return context;
}

// The logged-in user. It is SERVER STATE, so it comes from the query cache.
export function useMe() {
    return useQuery({ queryKey: queryKeys.me, queryFn: () => authApi.me() });
}
