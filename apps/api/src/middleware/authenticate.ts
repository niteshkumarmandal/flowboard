import type { NextFunction, Request, Response } from "express";
import { unauthorized } from "../lib/errors";
import { verifyAccessToken } from "../lib/tokens";
import { setRequestActor } from "../lib/requestContext";

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
    const header = req.get("authorization");
    if (!header || !header.startsWith("Bearer ")) {
        throw unauthorized();
    }

    const token = header.slice("Bearer ".length).trim();

    let userId: string;
    try {
        ({ userId } = await verifyAccessToken(token));
    } catch {
        // Expired, forged, wrong audience... all the same answer on purpose.
        throw unauthorized("Invalid or expired access token");
    }
    req.auth = { userId };
    setRequestActor(userId); // events caused by this request will name this user.
    next();
}

// Handlers call this to get the logged-in user id with a guaranteed type.
export function getAuth(req: Request): { userId: string } {
    if (!req.auth) {
        throw unauthorized();
    }
    return req.auth;
}
