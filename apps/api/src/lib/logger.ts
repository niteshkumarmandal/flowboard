import pino from "pino";
import { env } from "../config/env";

export const logger = pino({
    // Only messages at this level or more serious are written.
    // Order (least to most serious): trace < debug < info < warn < error < fatal
    level: env.LOG_LEVEL,
    redact: ["req.headers.authorization", "req.headers.cookie"],
    base: { instanceof: env.PORT }, // every log line carries the instance (the port) that wrote it.
    ...(env.NODE_ENV === "development" && {
        transport: {
            target: "pino-pretty",
            options: { colorize: true },
        },
    }),
});
