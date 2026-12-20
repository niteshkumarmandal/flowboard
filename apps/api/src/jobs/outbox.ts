import { and, asc, inArray, isNotNull, lt, isNull } from "drizzle-orm";
import { sql } from "drizzle-orm";
import pg from "pg";
import type { DomainEvent } from "@flowboard/shared";
import { OUTBOX_BATCH_SIZE, OUTBOX_RETENTION_DAYS, OUTBOX_SWEEP_MS } from "../config/constants";
import { env } from "../config/env";
import { db, type DbExecutor } from "../db/client";
import { outboxEvents, type Board } from "../db/schema";
import { logger } from "../lib/logger";
import { getRequestContext } from "../lib/requestContext";
import { dispatchDomainEvent } from "./queues";

const { Client } = pg;

// Who and where an event belongs to. Built from any "context" that has a board.
export function scopeOf(ctx: { board: Board }): { boardId: string; workspaceId: string } {
    return { boardId: ctx.board.id, workspaceId: ctx.board.workspaceId };
}

// ---------------------------------------------------------------
// WRITE SIDE: call this INSIDE the service's transaction.
// ---------------------------------------------------------------
export async function recordEvent(
    tx: DbExecutor,
    scope: { boardId: string; workspaceId: string },
    event: DomainEvent,
): Promise<void> {
    const [row] = await tx
        .insert(outboxEvents)
        .values({
            type: event.type,
            boardId: scope.boardId,
            workspaceId: scope.workspaceId,
            actorId: getRequestContext()?.actorId ?? null, // the request context from Phase 5
            payload: event.data,
        })
        .returning({ id: outboxEvents.id });

    // A wake-up call for the relay. Postgres delivers it ONLY if this transaction commits.
    if (row) await tx.execute(sql`select pg_notify('outbox', ${row.id})`);
}

// ---------------------------------------------------------------
// READ SIDE: move pending rows into the queue.
// Returns how many rows were dispatched.
// ---------------------------------------------------------------
export async function flushOutbox(batchSize = OUTBOX_BATCH_SIZE): Promise<number> {
    let total = 0;

    for (;;) {
        const dispatched = await db.transaction(async (tx) => {
            // Claim a batch. SKIP LOCKED: rows another relay holds are skipped, not waited for.
            const rows = await tx
                .select({ id: outboxEvents.id })
                .from(outboxEvents)
                .where(isNull(outboxEvents.publishedAt))
                .orderBy(asc(outboxEvents.createdAt), asc(outboxEvents.id))
                .limit(batchSize)
                .for("update", { skipLocked: true });

            for (const row of rows) {
                await dispatchDomainEvent(row.id); // add the job (or, in inline mode, process it now)
            }

            if (rows.length > 0) {
                await tx
                    .update(outboxEvents)
                    .set({ publishedAt: new Date() })
                    .where(
                        inArray(
                            outboxEvents.id,
                            rows.map((row) => row.id),
                        ),
                    );
            }
            return rows.length;
        });

        total += dispatched;
        if (dispatched < batchSize) return total; // the queue of pending rows is drained
    }
}

// Delete old, already-published rows so the table stays small.
async function pruneOutbox(): Promise<void> {
    const cutoff = new Date(Date.now() - OUTBOX_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    await db
        .delete(outboxEvents)
        .where(and(isNotNull(outboxEvents.publishedAt), lt(outboxEvents.publishedAt, cutoff)));
}

// ---------------------------------------------------------------
// The relay: wakes up on NOTIFY, and also on a timer (the safety net).
// ---------------------------------------------------------------
export function startOutboxRelay(): { close(): Promise<void> } {
    let closed = false;
    let running = false;
    let runAgain = false;
    let client: InstanceType<typeof Client> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let sweeps = 0;

    // Run one flush at a time; if triggered meanwhile, run once more afterwards.
    async function run(): Promise<void> {
        if (running) {
            runAgain = true;
            return;
        }
        running = true;
        try {
            do {
                runAgain = false;
                await flushOutbox();
            } while (runAgain && !closed);
        } catch (err) {
            logger.error({ err }, "outbox flush failed (will retry on the next trigger)");
        } finally {
            running = false;
        }
    }

    function scheduleReconnect(): void {
        if (closed || reconnectTimer) return;
        reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            void connect();
        }, 2000);
    }

    // A dedicated connection that LISTENs for "outbox" notifications.
    async function connect(): Promise<void> {
        if (closed) return;
        const next = new Client({ connectionString: env.DATABASE_URL });
        client = next;

        next.on("notification", () => void run());
        next.on("error", (err) => {
            logger.error({ err }, "outbox LISTEN connection error");
            scheduleReconnect();
        });
        next.on("end", () => scheduleReconnect());

        try {
            await next.connect();
            await next.query("LISTEN outbox");
            void run(); // catch up on anything that arrived while we were not listening
        } catch (err) {
            logger.error({ err }, "could not start the outbox LISTEN connection");
            scheduleReconnect();
        }
    }

    void connect();

    // Safety net: even if a NOTIFY was missed, nothing waits longer than ~5 s.
    const sweeper = setInterval(() => {
        void run();
        sweeps += 1;
        if (sweeps % 720 === 0)
            void pruneOutbox().catch((err) => logger.error({ err }, "outbox prune failed")); // hourly
    }, OUTBOX_SWEEP_MS);
    sweeper.unref();

    return {
        async close(): Promise<void> {
            closed = true;
            clearInterval(sweeper);
            if (reconnectTimer) clearTimeout(reconnectTimer);
            if (client) await client.end().catch(() => undefined);
        },
    };
}
