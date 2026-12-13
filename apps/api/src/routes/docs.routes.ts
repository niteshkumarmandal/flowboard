import { Router } from "express";
import { env } from "../config/env";
import { buildOpenApiSpec } from "../docs/openapi";

export const docsRouter = Router();

if (env.NODE_ENV !== "production") {
    // Build once, on first request, then reuse (the spec never changes while running).
    let cached: Record<string, unknown> | undefined;
    docsRouter.get("/openapi.json", (_req, res) => {
        cached ??= buildOpenApiSpec();
        res.status(200).json(cached);
    });
}
