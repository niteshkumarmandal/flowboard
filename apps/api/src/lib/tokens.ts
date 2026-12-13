import { createHash, randomBytes } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { ACCESS_TOKEN_TTL_SECONDS } from "../config/constants";
import { env } from "../config/env";

// ---------------------------------------------------------
// Opaque tokens: random strings that mean nothing by themselves
// ---------------------------------------------------------
export function generateOpaqueToken(): string {
    return randomBytes(32).toString("base64url");
}

// One-way fingerprint of a token. We store THIS in the database, never the token.
// Lookup flow: user sends token -> we hash it -> we search the DB for that hash.
export function hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
}

//---------------------------------------------
// Access token: signed JWTs
//---------------------------------------------

// jose wants the secret as bytes, not text.
const accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);

// Values that must match on verify. They stop a token meant for another system (that happens to share a key) from being accepted here.
const ISSUER = "flowboard";
const AUDIENCE = "flowboard-api";

export async function signAccessToken(userId: string): Promise<string> {
    return new SignJWT({})
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(userId)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
        .sign(accessKey);
}

// Returns the user id if the token is valid. THROWS if it is forged, expired, or malformed.
export async function verifyAccessToken(token: string): Promise<{ userId: string }> {
    const { payload } = await jwtVerify(token, accessKey, {
        algorithms: ["HS256"],
        issuer: ISSUER,
        audience: AUDIENCE,
    });

    if (typeof payload.sub !== "string") {
        throw new Error("Token has no subject");
    }
    return { userId: payload.sub };
}
