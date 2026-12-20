// Pub/sub channels (where messages are published)
export const eventChannel = (boardId: string): string => `rt:board:${boardId}:events`;
export const presenceChannel = (boardId: string): string => `rt:board:${boardId}:presence`;

// Normal keys (where data is stored)
export const seqKey = (boardId: string): string => `rt:board:${boardId}:seq`; // the event counter
export const presenceKey = (boardId: string): string => `rt:board:${boardId}`; // sorted set
export const ticketKey = (ticketHash: string): string => `rt:ticket:${ticketHash}`;

// Each user has a personal channel for notifications.
export const userChannel = (userId: string): string => `rt:user:${userId}:notifications`;
