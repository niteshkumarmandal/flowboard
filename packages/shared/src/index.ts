import { z } from "zod";

// Health check: What Get /health returns.
export const HealthResponseSchema = z.object({
    status: z.literal("ok"),
    uptimeSeconds: z.number().int().nonnegative(),
    timestamp: z.string(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

// Standard error shape. Every error from our API will look like this, so the fronted can handle errors in one single way.
export const ApiErrorSchema = z.object({
    error: z.object({
        code: z.string(),
        message: z.string(),
        details: z.unknown().optional(),
    }),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;
export * from "./auth";
export * from "./workspaces";
export * from "./boards";
export * from "./ordering";
export * from "./realtime";
export * from "./mentions";
export * from "./collab";
