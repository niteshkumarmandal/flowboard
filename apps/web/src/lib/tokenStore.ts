// The access token lives ONLY in thhis variable. Never in localStorage/sessionStorage.
let accessToken: string | null = null;

export function getAccessToken(): string | null {
    return accessToken;
}

export function setAccessToken(token: string | null): void {
    accessToken = token;
}

// ------ "session expired" notifications --------
const expiryListeners = new Set<() => void>();

// Subscribe. Returns an "unsubscribe" function (handy as a useEffect cleanup).
export function onSessionExpired(listener: () => void): () => void {
    expiryListeners.add(listener);
    return () => {
        expiryListeners.delete(listener);
    };
}

export function notifySessionExpired(): void {
    for (const listener of expiryListeners) listener();
}
