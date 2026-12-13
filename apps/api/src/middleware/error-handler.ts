import type { NextFunction, Request, Response } from "express";
import type { ApiError } from "@flowboard/shared";
import { AppError } from "../lib/errors";

function getClientErrorStatus(err: unknown): number | undefined {
    if (typeof err === "object" && err !== null && "status" in err) {
        const status = (err as { status?: unknown }).status;
        if (typeof status === "number" && status >= 400 && status < 500) return status;
    }
    return undefined;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
    // Case 1: an error WE threw on purpose. Safe to show.
    if (err instanceof AppError) {
        const body: ApiError = {
            error: { code: err.code, message: err.message, details: err.details },
        };
        res.status(err.status).json(body);
        return;
    }

    // Case 2: the client sent something unparseable (e.g. broken JSON).
    const clientStatus = getClientErrorStatus(err);
    if (clientStatus !== undefined) {
        const body: ApiError = { error: { code: "BAD_REQUEST", message: "Invalid request" } };
        res.status(clientStatus).json(body);
        return;
    }

    // Case 3: a real bug. Log everything for us, reveal nothing to the client.
    req.log.error({ err }, "unhandled error");
    const body: ApiError = { error: { code: "INTERNAL", message: "Something went wrong" } };
    res.status(500).json(body);
}
