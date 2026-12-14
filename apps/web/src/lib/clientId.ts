// One random id per browser tab, created when the page loads (not stored anywhere).
// Two tabs of the same user have DIFFERENT ids, so they see each other's changes.
export const CLIENT_ID: string =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`;
