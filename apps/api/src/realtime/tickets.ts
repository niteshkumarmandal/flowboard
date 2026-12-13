import { WS_TICKET_TTL_SECONDS } from "../config/constants";
import { generateOpaqueToken, hashToken } from "../lib/tokens";
import { ticketKey } from "./keys";
import { redis } from "./redis";

// Create a one-time ticket for this user. Returns the RAW ticket (for the browser);
// Redis only stores its hash, and forgets it after 30 seconds.
export async function issueWsTicket(userId: string): Promise<string> {
    const ticket = generateOpaqueToken();
    await redis.set(ticketKey(hashToken(ticket)), userId, "EX", WS_TICKET_TTL_SECONDS);
    return ticket;
}

// Use a ticket. GETDEL = "read and delete in ONE atomic step", so a ticket can never
// be used twice, even by two connections racing each other.
// Returns the user id, or null if the ticket is unknown, expired or already used.
export async function consumeWsTicket(ticket: string): Promise<string | null> {
    return redis.getdel(ticketKey(hashToken(ticket)));
}
