import { afterAll } from "vitest";
import { closeRedis } from "../realtime/redis";

// Close the shared redis connection after every test file so the process can  exit cleanly.
afterAll(async () => {
    await closeRedis();
});
