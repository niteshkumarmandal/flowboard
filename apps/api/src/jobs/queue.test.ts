import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { env } from "../config/env";
import { redis } from "../realtime/redis";

let connection: Redis;
let queue: Queue;
let worker: { close(): Promise<void> } | undefined;
let queueName: string;

async function waitUntil(
    condition: () => Promise<boolean> | boolean,
    timeoutMs = 5000,
): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (await condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error("Timed out waiting for the condition");
}

beforeEach(async () => {
    await redis.flushdb(); // the TEST Redis database only (database 1)
    connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    queueName = `test-${Math.random().toString(36).slice(2)}`;
    queue = new Queue(queueName, { connection });
});

afterEach(async () => {
    await worker?.close();
    worker = undefined;
    await queue.close();
    connection.disconnect();
});

describe("BullMQ behaviour we rely on", () => {
    it("retries a failing job with backoff until it succeeds", async () => {
        let calls = 0;
        worker = new Worker(
            queueName,
            async () => {
                calls += 1;
                if (calls < 3) throw new Error("temporary failure"); // fails twice...
                return "ok"; // ...then works
            },
            { connection },
        );

        await queue.add("job", {}, { attempts: 5, backoff: { type: "fixed", delay: 50 } });

        await waitUntil(async () => (await queue.getJobCounts("completed")).completed === 1);
        expect(calls).toBe(3); // two failures + the success
    });

    it("moves a job to the failed set when all attempts are used", async () => {
        let calls = 0;
        worker = new Worker(
            queueName,
            async () => {
                calls += 1;
                throw new Error("always broken");
            },
            { connection },
        );

        await queue.add("job", {}, { attempts: 3, backoff: { type: "fixed", delay: 30 } });

        await waitUntil(async () => (await queue.getJobCounts("failed")).failed === 1);
        expect(calls).toBe(3); // tried exactly as many times as allowed
    });

    it("ignores a second add with the same jobId (one job, not two)", async () => {
        const jobId = "11111111-1111-4111-8111-111111111111";
        await queue.add("job", { n: 1 }, { jobId });
        await queue.add("job", { n: 2 }, { jobId });

        const counts = await queue.getJobCounts("waiting", "delayed", "active");

        expect((counts.waiting ?? 0) + (counts.delayed ?? 0) + (counts.active ?? 0)).toBe(1);
    });

    it("a handler that is idempotent can safely run more than once", async () => {
        const seen = new Set<string>(); // stands in for a unique database key
        let created = 0;
        worker = new Worker(
            queueName,
            async (job) => {
                const key = (job.data as { key: string }).key;
                if (!seen.has(key)) {
                    seen.add(key);
                    created += 1; // "insert ... on conflict do nothing"
                }
                if (job.attemptsMade < 1) throw new Error("fail AFTER doing the work"); // forces a retry
            },
            { connection },
        );

        await queue.add(
            "job",
            { key: "mention:1:bob" },
            { attempts: 3, backoff: { type: "fixed", delay: 30 } },
        );

        await waitUntil(async () => (await queue.getJobCounts("completed")).completed === 1);
        expect(created).toBe(1); // the work ran twice, but its effect happened once
    });
});
