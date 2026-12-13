import { Router } from "express";
import { z } from "zod";
import type { TicketResponseSchema } from "@flowboard/shared";
import { WS_TICKET_TTL_SECONDS } from "../config/constants";
import { authenticate, getAuth } from "../middleware/authenticate";
import { ticketLimiter } from "../middleware/rate-limit";
import { issueWsTicket } from "../realtime/tickets";

export const realtimeRouter = Router();

// POST /realtime/ticket -> {ticket, expiresInSeconds}
// Needs a normal access token. The returned ticket is good for ONE WebSocket connection.
realtimeRouter.post("/ticket", authenticate, ticketLimiter, async (req, res) => {
    const ticket = await issueWsTicket(getAuth(req).userId);
    const body: z.infer<typeof TicketResponseSchema> = {
        ticket,
        expiresInSeconds: WS_TICKET_TTL_SECONDS,
    };
    res.status(200).json(body);
});
