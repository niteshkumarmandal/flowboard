import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Thes values replace process.env during tests.
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      DATABASE_URL: "postgres://test:test@localhost:5432/test",
      REDIS_URL: "redis://localhost:6379",
    },
  },
});
