// localStorage can THROW (blocked by the browser, private mode, quota). Never trust it.
export function readStorage(key: string): string | null {
    try {
        return window.localStorage.getItem(key);
    } catch {
        return null;
    }
}

export function writeStorage(key: string, value: string): void {
    try {
        window.localStorage.setItem(key, value);
    } catch {
        // Ignore: this is only a convenience, the app works without it.
    }
}

// The key under which we remeber the last workspace you looket at.
export const LAST_WORKSPACE_KEY = "flowboard:lastWorkspaceId";
