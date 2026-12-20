import { randomUUID } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { LoginInput, PublicUser, SignupInput } from "@flowboard/shared";
import {
    EMAIL_VERIFY_TTL_HOURS,
    PASSWORD_RESET_TTL_MINUTES,
    REFRESH_TOKEN_TTL_DAYS,
} from "../../config/constants";
import { env } from "../../config/env";
import { db, type DbExecutor } from "../../db/client";
import { isUniqueViolation } from "../../db/errors";
import { oneTimeTokens, refreshTokens, users, type User } from "../../db/schema";
import { AppError, conflict, unauthorized } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { enqueueEmail } from "../../jobs/queues";
import { getDummyHash, hashPassword, verifyPassword } from "../../lib/password";
import { addDays, addHours, addMinutes } from "../../lib/time";
import { generateOpaqueToken, hashToken, signAccessToken } from "../../lib/tokens";

export interface AuthResult {
    user: PublicUser;
    accessToken: string;
    refreshToken: string;
}

type OneTimeTokenType = "email_verify" | "password_reset";

// -----------------------------------------------
// Small private helpers
// -----------------------------------------------

// Convert a database row  into the safe-to-send version
export function toPublicUser(user: User): PublicUser {
    return {
        id: user.id,
        email: user.email,
        name: user.name,
        emailVerified: user.emailVerifiedAt !== null,
    };
}

async function sendMailSafely(message: { to: string; subject: string; text: string }) {
    try {
        await enqueueEmail(message);
    } catch (err) {
        // Could not even enqueue (Redis down?). The user can request another email.
        logger.error({ err, to: message.to, subject: message.subject }, "failed to enqueue email");
    }
}

// Create a new login session: one refresh-token row + a fresh access token.
// "familyId" groups all refresh tokens of one login. A brand-new login gets a new family;
// a token rotation reuses the existing one.
async function createSession(
    executor: DbExecutor, // either "db" or a transaction "tx"
    userId: string,
    familyId: string = randomUUID(),
): Promise<{ accessToken: string; refreshToken: string }> {
    const refreshToken = generateOpaqueToken();

    await executor.insert(refreshTokens).values({
        userId,
        familyId,
        tokenHash: hashToken(refreshToken),
        expiresAt: addDays(new Date(), REFRESH_TOKEN_TTL_DAYS),
    });

    const accessToken = await signAccessToken(userId);
    return { accessToken, refreshToken };
}

// Create an email token. Returns the RAW token (to email); stores only its hash.
async function issueOneTimeToken(
    executor: DbExecutor,
    userId: string,
    type: OneTimeTokenType,
    expiresAt: Date,
): Promise<string> {
    // Only one live token per user per purpose: delete older unused ones.
    // (Requesting a second reset link invalidates the first.)
    await executor
        .delete(oneTimeTokens)
        .where(
            and(
                eq(oneTimeTokens.userId, userId),
                eq(oneTimeTokens.type, type),
                isNull(oneTimeTokens.usedAt),
            ),
        );

    const rawToken = generateOpaqueToken();
    await executor.insert(oneTimeTokens).values({
        userId,
        type,
        tokenHash: hashToken(rawToken),
        expiresAt,
    });

    return rawToken;
}

async function consumeOneTimeToken(
    executor: DbExecutor,
    rawToken: string,
    type: OneTimeTokenType,
): Promise<string> {
    const rows = await executor
        .update(oneTimeTokens)
        .set({ usedAt: new Date() })
        .where(
            and(
                eq(oneTimeTokens.tokenHash, hashToken(rawToken)),
                eq(oneTimeTokens.type, type),
                isNull(oneTimeTokens.usedAt),
                gt(oneTimeTokens.expiresAt, new Date()),
            ),
        )
        .returning({ userId: oneTimeTokens.userId });

    const row = rows[0];
    if (!row) {
        throw new AppError(400, "INVALID_TOKEN", "This link is invalid or has expired");
    }
    return row.userId;
}

function sendVerificationEmail(to: string, name: string, rawToken: string) {
    const link = `${env.APP_URL}/verify-email?token=${rawToken}`;
    return sendMailSafely({
        to,
        subject: "Verify your email for Flowboard",
        text: `Hi ${name},\n\nPlease verify your email by opening this link:\n${link}\n\nThe link expires in ${EMAIL_VERIFY_TTL_HOURS} hours.\n`,
    });
}

// ----------------------------------------------------
// SIGNUP
//-----------------------------------------------------
export async function signup(input: SignupInput): Promise<AuthResult> {
    const passwordHash = await hashPassword(input.password);
    let created;
    try {
        created = await db.transaction(async (tx) => {
            const [user] = await tx
                .insert(users)
                .values({ email: input.email, name: input.name, passwordHash })
                .returning();
            if (!user) throw new Error("Insert returned no row");

            const verifyToken = await issueOneTimeToken(
                tx,
                user.id,
                "email_verify",
                addHours(new Date(), EMAIL_VERIFY_TTL_HOURS),
            );
            const session = await createSession(tx, user.id);

            return { user, verifyToken, session };
        });
    } catch (err) {
        if (isUniqueViolation(err)) {
            throw conflict("An account with this email already exists", "EMAIL_TAKEN");
        }
        throw err;
    }
    // The transaction in committed. Now it is safe to email.
    await sendVerificationEmail(created.user.email, created.user.name, created.verifyToken);

    return { user: toPublicUser(created.user), ...created.session };
}

//--------------------------------------------------------
// LOGIN
//--------------------------------------------------------
export async function login(input: LoginInput): Promise<AuthResult> {
    const [user] = await db.select().from(users).where(eq(users.email, input.email)).limit(1);
    // TIMING PROTECTION: if the user does not exist we STILL run a full password check against a dummy hash. Otherwise "unknown email" would answer in 2ms and "wrong password" in 60ms, and an attacker could measure which emails have accounts.
    const hashToCheck = user?.passwordHash ?? (await getDummyHash());
    const passwordOk = await verifyPassword(hashToCheck, input.password);

    // ENUMERATION PROTECTION: one message for both failures.
    if (!user || !passwordOk) {
        throw unauthorized("Invalid email or password");
    }

    // Every login starts a NEW token family.
    const session = await createSession(db, user.id);
    return { user: toPublicUser(user), ...session };
}

//----------------------------------------------------------
// REFRESH (token rotation + reuse detection)
//----------------------------------------------------------
type RefreshOutcome =
    | { kind: "ok"; user: User; session: { accessToken: string; refreshToken: string } }
    | { kind: "invalid" }
    | { kind: "reuse"; userId: string };

export async function refreshSession(rawToken: string): Promise<AuthResult> {
    const tokenHash = hashToken(rawToken);

    // We RETURN an outcome from the transaction instead of throwing inside it.
    // Why? A throw would ROLL BACK the transaction, undoing the "revoke family"
    // update we need to keep when reuse is detected.
    const outcome = await db.transaction(async (tx): Promise<RefreshOutcome> => {
        const [row] = await tx
            .select()
            .from(refreshTokens)
            .where(eq(refreshTokens.tokenHash, tokenHash))
            .limit(1);

        // Unknown, revoked, or expired: just reject.
        if (!row || row.revokedAt || row.expiresAt <= new Date()) {
            return { kind: "invalid" };
        }

        // ATOMIC CLAIM: mark it used only if nobody has used it yet.
        const claimed = await tx
            .update(refreshTokens)
            .set({ usedAt: new Date() })
            .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.usedAt)))
            .returning({ id: refreshTokens.id });

        if (claimed.length === 0) {
            // Someone used this token before. It has been copied. Kill the whole family.
            await tx
                .update(refreshTokens)
                .set({ revokedAt: new Date() })
                .where(
                    and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)),
                );
            return { kind: "reuse", userId: row.userId };
        }

        const [user] = await tx.select().from(users).where(eq(users.id, row.userId)).limit(1);
        if (!user) return { kind: "invalid" };

        // ROTATION: issue a brand-new refresh token in the SAME family.
        const session = await createSession(tx, user.id, row.familyId);
        return { kind: "ok", user, session };
    });

    if (outcome.kind === "reuse") {
        logger.warn(
            { userId: outcome.userId },
            "refresh token reuse detected, session family revoked",
        );
        throw unauthorized("Session expired, please log in again");
    }
    if (outcome.kind === "invalid") {
        throw unauthorized("Session expired, please log in again");
    }
    return { user: toPublicUser(outcome.user), ...outcome.session };
}

//----------------------------------------------------------
// LOGOUT
//----------------------------------------------------------
export async function logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;

    const [row] = await db
        .select({ familyId: refreshTokens.familyId })
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, hashToken(rawToken)))
        .limit(1);

    if (!row) return;

    // Revoke the whole family so every token from this login stops working.
    await db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
}

//----------------------------------------------------------
// ME
//----------------------------------------------------------
export async function getMe(userId: string): Promise<PublicUser> {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw unauthorized(); // token valid, but the account is gone
    return toPublicUser(user);
}

// ---------------------------------------------------------
// EMAIL VERIFICATION
// ---------------------------------------------------------
export async function verifyEmail(rawToken: string): Promise<void> {
    await db.transaction(async (tx) => {
        const userId = await consumeOneTimeToken(tx, rawToken, "email_verify");
        await tx.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId));
    });
}

export async function resendVerification(userId: string): Promise<void> {
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw unauthorized();
    if (user.emailVerifiedAt) return; // already verified, nothing to do

    const token = await issueOneTimeToken(
        db,
        user.id,
        "email_verify",
        addHours(new Date(), EMAIL_VERIFY_TTL_HOURS),
    );
    await sendVerificationEmail(user.email, user.name, token);
}

// ---------------------------------------------------------
// PASSWORD RESET
// --------------------------------------------------------
// Returns nothing, whether or not the email exists. The route answers 202 either way, so attackers cannot use this endpoint to discover which emails are registered.
export async function requestPasswordReset(email: string): Promise<void> {
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) return;

    const token = await issueOneTimeToken(
        db,
        user.id,
        "password_reset",
        addMinutes(new Date(), PASSWORD_RESET_TTL_MINUTES),
    );
    const link = `${env.APP_URL}/reset-password?token=${token}`;

    await sendMailSafely({
        to: user.email,
        subject: "Reset your Flowboard password",
        text: `Hi ${user.name},\n\nOpen this link to choose a new password:\n${link}\n\nThe link expires in ${PASSWORD_RESET_TTL_MINUTES} minutes. If you did not ask for this, you can ignore this email.\n`,
    });
}

export async function resetPassword(rawToken: string, newPassword: string): Promise<void> {
    // Hash first (slow work outside the transaction).
    const newHash = await hashPassword(newPassword);

    await db.transaction(async (tx) => {
        const userId = await consumeOneTimeToken(tx, rawToken, "password_reset");

        await tx.update(users).set({ passwordHash: newHash }).where(eq(users.id, userId));

        // SECURITY: if someone knew the old password, they may be logged in somewhere.
        // Kill EVERY session of this user. The user logs in again with the new password.
        await tx
            .update(refreshTokens)
            .set({ revokedAt: new Date() })
            .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
    });
}
