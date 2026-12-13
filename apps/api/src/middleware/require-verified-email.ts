import { eq } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import { db } from "../db/client";
import { users } from "../db/schema";
import { AppError, unauthorized } from "../lib/errors";
import { getAuth } from "./authenticate";

export async function requireVerifiedEmail(req: Request, _res: Response, next: NextFunction) {
    const { userId } = getAuth(req);

    const [row] = await db
        .select({ verifiedAt: users.emailVerifiedAt })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

    // The token was valid but the user no longer exists (deleted account).
    if (!row) throw unauthorized();

    if (!row.verifiedAt) {
        throw new AppError(403, "EMAIL_NOT_VERIFIED", "Please verify your email address first");
    }

    next();
}
