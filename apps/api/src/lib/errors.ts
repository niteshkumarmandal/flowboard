// An error that we THROW ON PURPOSE and that is safe to show to the user.
// (A normal unexpected crash is NOT an AppError and becomes a generic 500.)
export class AppError extends Error {
    readonly status: number; // HTTP status code, e.g. 404
    readonly code: string; // machine-friendly, e.g. "NOT_FOUND"
    readonly details?: unknown; // optional extra info, e.g. which fields were invalid

    constructor(status: number, code: string, message: string, details?: unknown) {
        super(message);
        this.name = "AppError";
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

// Shortcuts so the calling code reads like English: throw notFound("Workspace not found")
export const badRequest = (message: string, code = "BAD_REQUEST") =>
    new AppError(400, code, message);

export const unauthorized = (message = "Authentication required") =>
    new AppError(401, "UNAUTHORIZED", message);

export const forbidden = (message = "You do not have permission to do this") =>
    new AppError(403, "FORBIDDEN", message);

export const notFound = (message = "Not found") => new AppError(404, "NOT_FOUND", message);

export const conflict = (message: string, code = "CONFLICT") => new AppError(409, code, message);
