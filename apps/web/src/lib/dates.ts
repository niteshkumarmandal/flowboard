const pad = (n: number): string => String(n).padStart(2, "0");

// Server value (UTC ISO text) -> value for <input type = "datetime-local"> in the USER's local time.
// "2026-12-24T10:00:00.000Z" in India becomes "2026-12-24T15:30".
export function isoToLocalInput(iso: string | null): string {
    if (!iso) return "";
    const d = new Date(iso);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// <input type="datetime-local"> value (local time, no zone) -> UTC ISO text for the server.
// Browsers read "YYYY-MM-DDTHH:mm" as LOCAL time, which is exactly what we want.
// An empty input means "no due date", so we return null.
export function localInputToIso(value: string): string | null {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function formatDueDate(iso: string): string {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(iso));
}

export function isOverdue(iso: string, now: Date = new Date()): boolean {
    return new Date(iso).getTime() < now.getTime();
}
