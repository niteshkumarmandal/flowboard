import { PRESENCE_TTL_MS } from "../config/constants";
import { presenceChannel, presenceKey } from "./keys";
import { redis } from "./redis";

// "userId:connectionId" (a uuid contains no ":", so splitting on the first ":" is safe)
export const presenceMember = (userId: string, connectionId: string): string =>
    `${userId}:${connectionId}`;

// Add (or refresh) one connection.
export async function addPresence(
    boardId: string,
    userId: string,
    connectionId: string,
): Promise<void> {
    const key = presenceKey(boardId);
    await redis
        .multi()
        .zadd(key, Date.now() + PRESENCE_TTL_MS, presenceMember(userId, connectionId)) // score = expiry time
        .pexpire(key, PRESENCE_TTL_MS * 2)
        .exec();
}

export async function removePresence(
    boardId: string,
    userId: string,
    connectionId: string,
): Promise<void> {
    await redis.zrem(presenceKey(boardId), presenceMember(userId, connectionId));
}

// Push the expiry of many connections forward (called every 20 seconds for the connections we hold).
export async function refreshPresence(boardId: string, members: string[]): Promise<void> {
    if (members.length === 0) return;
    const key = presenceKey(boardId);
    const score = Date.now() + PRESENCE_TTL_MS;
    await redis
        .multi()
        .zadd(key, ...members.flatMap((member) => [score, member]))
        .pexpire(key, PRESENCE_TTL_MS * 2)
        .exec();
}

// Distinct user ids currently on the board. Cleans expired members first.
export async function listPresence(boardId: string): Promise<string[]> {
    const key = presenceKey(boardId);
    const results = await redis
        .multi()
        .zremrangebyscore(key, "-inf", Date.now()) // remove everything whose expiry time has passed
        .zrange(key, 0, -1)
        .exec();

    const members = (results?.[1]?.[1] as string[] | undefined) ?? [];
    const userIds = new Set(members.map((member) => member.split(":")[0] ?? "").filter(Boolean));
    return [...userIds].sort();
}

// Compute the list and broadcast it to every server (and so to every watcher).
export async function publishPresence(boardId: string): Promise<string[]> {
    const userIds = await listPresence(boardId);
    await redis.publish(presenceChannel(boardId), JSON.stringify({ userIds }));
    return userIds;
}
