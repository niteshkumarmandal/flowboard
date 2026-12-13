const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

// Each returns a NEW Date; the original is not changed.
export const addMinutes = (date: Date, minutes: number): Date =>
    new Date(date.getTime() + minutes * MINUTE_MS);

export const addHours = (date: Date, hours: number): Date =>
    new Date(date.getTime() + hours * HOUR_MS);

export const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * DAY_MS);
