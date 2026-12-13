import type { Request, Response } from "express";
import type { ApiError } from "@flowboard/shared";

export function notFoundHandler(req: Request, res: Response): void {
    const body: ApiError = {
        error: {
            code: "NOT_FOUND",
            message: `Route ${req.method} ${req.path} not found`,
        },
    };
    res.status(404).json(body);
}
