import type { NextFunction, Request, Response } from "express";
import { CLIENT_HEADER_NAME } from "../config/constants";
import { forbidden } from "../lib/errors";

export function requireClientHeader(req: Request, _res: Response, next: NextFunction) {
    // We only check the header EXISTS; its value is not secret.
    // The protection comes from the browser rule: cross-site pages cannot set custom headers.
    if (!req.get(CLIENT_HEADER_NAME)) {
        throw forbidden("Missing client header");
    }
    next();
}
