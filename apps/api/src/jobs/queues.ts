import { Queue } from "bullmq";
import { JOB_ATTEMPTS, JOB_BACKOFF_MS } from "../config/constants";
import { env } from "../config/env";
import type { MailMessage } from "../lib/mailer";
import { getBullConnection } from "./connection";
import { handleDomainEvent } from "./handlers/domainEvents";
import { sendMail } from "../lib/mailer";

export const QUEUE_NAMES = {
    domainEvents: "domain-events",
    emails: "emails",
} as const;

// Applied to every job unless overridden.
const defaultJobOptions = {
    attempts: JOB_ATTEMPTS,
    backoff: { type: "exponential" as const, delay: JOB_BACKOFF_MS }, // 1 s, 2 s, 4 s, 8 s
    removeOnComplete: { age: 3600, count: 1000 }, // job data may hold secret links: do not keep it long
    removeOnFail: { age: 24 * 3600 }, // keep failures for a day so a human can inspect them
};

const queues = new Map<string, Queue>();

// Created on first use and then reused.
export function getQueue(name: string): Queue {
    let queue = queues.get(name);
    if (!queue) {
        queue = new Queue(name, { connection: getBullConnection(), defaultJobOptions });
        queues.set(name, queue);
    }
    return queue;
}

export async function closeQueues(): Promise<void> {
    await Promise.all([...queues.values()].map((queue) => queue.close()));
    queues.clear();
}

// ---------------------------------------------------------------
// Emails: no longer sent inside the request.
// ---------------------------------------------------------------
export async function enqueueEmail(message: MailMessage): Promise<void> {
    if (env.JOBS_MODE === "inline") {
        await sendMail(message); // tests: send right now (mocked there)
        return;
    }
    await getQueue(QUEUE_NAMES.emails).add("send", message);
}

// ---------------------------------------------------------------
// Domain events: called by the outbox relay.
// ---------------------------------------------------------------
export async function dispatchDomainEvent(eventId: string): Promise<void> {
    if (env.JOBS_MODE === "inline") {
        await handleDomainEvent(eventId); // tests: process right now
        return;
    }
    // jobId = eventId: adding the same event twice creates ONE job.
    await getQueue(QUEUE_NAMES.domainEvents).add("process", { eventId }, { jobId: eventId });
}
