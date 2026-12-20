import type { Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import type { ApiError } from "@flowboard/shared";
import { env } from "../config/env";

function createLimiter(options: { windowMs: number; limit: number }) {
    return rateLimit({
        windowMs: options.windowMs, // the time window
        limit: options.limit, // max requests per window per client
        standardHeaders: "draft-7", // send RateLimit-* headers
        legacyHeaders: false, // skip the old X-RateLimit-* headers
        skip: () => env.NODE_ENV === "test",
        handler: (_req: Request, res: Response) => {
            const body: ApiError = {
                error: {
                    code: "RATE_LIMITED",
                    message: "Too many requests, please try again later",
                },
            };
            res.status(429).json(body);
        },
    });
}

// Login / signup: 20 attempts per 15 minutes per IP.
export const authLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 20 });

// Anything that sends an email: 5 per hour per IP.
export const emailLimiter = createLimiter({ windowMs: 60 * 60 * 1000, limit: 5 });

// Reconnecting browsers ask for a fresh ticket each time: allow plenty, but not unlimited.
export const ticketLimiter = createLimiter({ windowMs: 60 * 1000, limit: 60 });

// Writing comments: 30 per minute per IP.
export const commentLimiter = createLimiter({ windowMs: 60 * 1000, limit: 30 });
