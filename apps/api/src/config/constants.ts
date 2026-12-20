// --- Access token (the short-lived JWT) ---
// Short life = small damage window if it leaks. 15 minutes is a common choice.
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

// --- Refresh token (the long-lived cookie secret) ---
export const REFRESH_TOKEN_TTL_DAYS = 30;
export const REFRESH_COOKIE_NAME = "refresh_token";

// --- One-time tokens sent by email ---
export const EMAIL_VERIFY_TTL_HOURS = 24;
export const PASSWORD_RESET_TTL_MINUTES = 30; // short: a reset link is powerful
export const INVITE_TTL_DAYS = 7;

// --- CSRF defence ---
// The browser app must send this header on cookie-based endpoints (refresh, logout).
// A malicious website cannot add custom headers to cross-site requests
// without our server's permission, so a request WITH this header came from our app.
export const CLIENT_HEADER_NAME = "x-flowboard-client";

// --- Board size limits (quotas) ---
export const MAX_LISTS_PER_BOARD = 50;
export const MAX_CARDS_PER_BOARD = 2000;
export const MAX_LABELS_PER_BOARD = 30;

// --- Realtime ---
export const WS_TICKET_TTL_SECONDS = 30; // a ticket must be used within 30 s
export const WS_MAX_MESSAGE_BYTES = 16 * 1024; // refuse bigger frames (clients only send tiny messages)
export const WS_MAX_SUBSCRIPTIONS = 20; // boards one connection may watch at the same time
export const WS_RATE_LIMIT_MESSAGES = 100; // max messages...
export const WS_RATE_LIMIT_WINDOW_MS = 10_000; // ...per 10 seconds, per connection
export const WS_SERVER_PING_MS = 30_000; // how often the server checks that sockets are alive
export const PRESENCE_TTL_MS = 60_000; // a presence entry expires after 60 s without a refresh
export const PRESENCE_REFRESH_MS = 20_000; // servers refresh their connections' entries every 20 s
export const SEQ_TTL_SECONDS = 7 * 24 * 60 * 60; // a board's counter expires after 7 idle days

// --- Comments ---
export const MAX_COMMENTS_PER_CARD = 500;

// --- Background jobs ---
export const JOB_ATTEMPTS = 5; // total tries per job
export const JOB_BACKOFF_MS = 1000; // first retry after 1 s, then 2 s, 4 s, 8 s...
export const OUTBOX_BATCH_SIZE = 100;
export const OUTBOX_SWEEP_MS = 5000; // safety-net poll, in case a NOTIFY was missed
export const OUTBOX_RETENTION_DAYS = 7; // published rows older than this are deleted
