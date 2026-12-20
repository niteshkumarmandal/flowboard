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

// Postgres error code 23503 = foreign key violation ("the row you point at does not exist").
export function isForeignKeyViolation(err: unknown): boolean {
    const FK_VIOLATION = "23503";
    if (readCode(err) === FK_VIOLATION) return true;
    if (typeof err === "object" && err !== null && "cause" in err) {
        return readCode((err as { cause?: unknown }).cause) === FK_VIOLATION;
    }
    return false;
}
