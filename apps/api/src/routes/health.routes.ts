import { sql } from "drizzle-orm";
import { Router } from "express";
import type { HealthResponse } from "@flowboard/shared";
import { db } from "../db/client";

export const healthRouter = Router();

// Liveness: the process is running.
healthRouter.get("/health", (_req, res) => {
    const body: HealthResponse = {
        status: "ok",
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
    };

    res.status(200).json(body);
});

// Readiness: can we actually reach the database?
healthRouter.get("/ready", async (req, res) => {
    try {
        await db.execute(sql`select 1`); // the cheapest possible query
        res.status(200).json({ status: "ready" });
    } catch (err) {
        req.log.error({ err }, "readiness check failed");
        // 503 = "Service Unavailable"
        res.status(503).json({ status: "not_ready" });
    }
});
