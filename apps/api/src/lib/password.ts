import { hash, verify } from "@node-rs/argon2";

// Cost settings: the "slowness dial". Raising them make attackers' lives harder but also makes every login slower. These are OWASP's minimum recommedation.
const ARGON2_OPTIONS = {
    memoryCost: 19456, // in KiB, about 19 MiB
    timemCost: 2,
    parallesism: 1,
};

// Turn a plain password into a storable hash string.
// The result looks like "$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>".
// It contains everything needed to verify later, including the salt and settings.
export async function hashPassword(password: string): Promise<string> {
    return hash(password, ARGON2_OPTIONS);
}

// Check a password against a stored hash. Returns true/false, never throws.
export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
    try {
        return await verify(storedHash, password);
    } catch {
        // A malformed hash string makes verify() throw. Treat it as "does not match".
        return false;
    }
}

// A real, valid hash of a throwaway password, created lazily and then remembered.
// Used to waste the same CPU time when the email does not exist (see auth.service.ts).
let dummyHashPromise: Promise<string> | undefined;
export function getDummyHash(): Promise<string> {
    dummyHashPromise ??= hashPassword("not-a-real-password-just-for-timing");
    return dummyHashPromise;
}
