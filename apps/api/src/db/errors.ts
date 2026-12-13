// Safely read a "code" property from something unknown.
function readCode(value: unknown): unknown {
    if (typeof value === "object" && value != null && "code" in value) {
        return (value as { code?: unknown }).code;
    }
    return undefined;
}

export function isUniqueViolation(err: unknown): boolean {
    const UNIQUE_VIOLATION = "23505";
    if (readCode(err) === UNIQUE_VIOLATION) return true;

    // Some drizzle versions wrap the driver error inside err.cause.
    if (typeof err === "object" && err !== null && "cause" in err) {
        return readCode((err as { cause?: unknown }).cause) === UNIQUE_VIOLATION;
    }
    return false;
}
