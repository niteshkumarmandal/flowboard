import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    LOG_LEVEL: z
        .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
        .default("info"),

    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1),

    // A weak signing secret is a security hole, so we enforce a minimum length.
    JWT_ACCESS_SECRET: z.string().min(32, "must be at least 32 characters"),

    // Where the web app lives (used to build links inside emails).
    APP_URL: z.string().min(1),

    // Email server settings. In dev this is Mailpit; in production a real provider.
    SMTP_HOST: z.string().min(1),
    SMTP_PORT: z.coerce.number().int().positive(),
    MAIL_FROM: z.string().min(1),

    // "queue": real BullMQ jobs (development, production).
    // "inline": run jobs immediately in the same process (tests: deterministic, no timing).
    JOBS_MODE: z.enum(["queue", "inline"]).default("queue"),

    // Run the queue workers and the outbox relay inside this process?
    // true for development; in production you may run separate worker processes instead.
    RUN_WORKERS: z
        .enum(["true", "false"])
        .default("true")
        .transform((value) => value === "true"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
    console.error("Invalid environment variables:");
    for (const issue of parsed.error.issues) {
        console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
    }
    process.exit(1);
}

export const env = parsed.data;
