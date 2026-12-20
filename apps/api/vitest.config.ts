import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./src/test/constants";

export default defineConfig({
    test: {
        environment: "node",
        globalSetup: ["./src/test/global-setup.ts"],
        fileParallelism: false, // test files share one database, so run them one by one
        setupFiles: ["./src/test/setup.ts"],
        env: {
            NODE_ENV: "test",
            LOG_LEVEL: "silent",
            DATABASE_URL: TEST_DATABASE_URL,
            REDIS_URL: "redis://localhost:6379/1", // database 1 : separate from dev data (database 0)
            JWT_ACCESS_SECRET: "test-secret-test-secret-test-secret-123456",
            APP_URL: "http://localhost:5173",
            SMTP_HOST: "localhost",
            SMTP_PORT: "1025",
            MAIL_FROM: "Flowboard <test@flowboard.local>",

            JOBS_MODE: "inline", // tests run jobs immediately: no waiting, no flakiness
            RUN_WORKERS: "false",
        },
    },
});
