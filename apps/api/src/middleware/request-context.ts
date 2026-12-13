import type { NextFunction, Request, Response } from "express";
import { CLIENT_ID_HEADER } from "@flowboard/shared";
import { runWithRequestContext } from "../lib/requestContext";

// A client id is just an opaque random string. we accept only a safe shape, because it ends up inside vents that other people receive.
const CLIENT_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

export function requestContextMiddleware(req: Request, _res: Response, next: NextFunction): void {
    const header = req.get(CLIENT_ID_HEADER);
    const clientId = header && CLIENT_ID_PATTERN.test(header) ? header : null;

    // Everything that happens inside next() belongs to THIS request's context.
    runWithRequestContext({ clientId, actorId: null }, () => next());
}
