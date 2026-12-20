import { Worker } from "bullmq";
import type { MailMessage } from "../lib/mailer";
import { logger } from "../lib/logger";
import { getBullConnection } from "./connection";
import { handleDomainEvent } from "./handlers/domainEvents";
import { sendEmailJob } from "./handlers/email";
import { startOutboxRelay } from "./outbox";
import { QUEUE_NAMES, closeQueues } from "./queues";

export interface WorkerHandle {
    close(): Promise<void>;
}

export function startWorkers(): WorkerHandle {
    const connection = getBullConnection();

    const domainWorker = new Worker<{ eventId: string }>(
        QUEUE_NAMES.domainEvents,
        (job) => handleDomainEvent(job.data.eventId),
        { connection, concurrency: 5 },
    );

    const emailWorker = new Worker<MailMessage>(
        QUEUE_NAMES.emails,
        (job) => sendEmailJob(job.data),
        {
            connection,
            concurrency: 5,
        },
    );

    for (const worker of [domainWorker, emailWorker]) {
        worker.on("failed", (job, err) => {
            const attemptsMade = job?.attemptsMade ?? 0;
            const attemptsAllowed = job?.opts.attempts ?? 1;
            const willRetry = attemptsMade < attemptsAllowed;
            logger.error(
                {
                    err,
                    queue: worker.name,
                    jobId: job?.id,
                    attemptsMade,
                    attemptsAllowed,
                    willRetry,
                },
                willRetry ? "job failed (will retry)" : "job FAILED PERMANENTLY (no retries left)",
            );
        });
        worker.on("error", (err) => logger.error({ err, queue: worker.name }, "worker error"));
    }

    const relay = startOutboxRelay();
    logger.info("workers and outbox relay started");

    return {
        async close(): Promise<void> {
            await relay.close(); // stop adding jobs first
            await Promise.all([domainWorker.close(), emailWorker.close()]); // finish the jobs in progress
            await closeQueues();
        },
    };
}
