import { eq } from "drizzle-orm";
import { generateNKeysBetween } from "fractional-indexing";
import { env } from "../config/env";
import { db, pool } from "../db/client";
import { boards, cards, lists, memberships, users, workspaces } from "../db/schema";
import { hashPassword } from "../lib/password";
import { makeSlug } from "../lib/slug";

const SEED_EMAIL = "seed@example.com";
const BOARD_COUNT = 50;
const LISTS_PER_BOARD = 5;
const CARDS_PER_LIST = 200;

async function main() {
    if (env.NODE_ENV === "production") {
        throw new Error("Refusing to seed a production database");
    }

    // Remove previous seed data so the script can be re-run.
    const [existing] = await db.select().from(users).where(eq(users.email, SEED_EMAIL)).limit(1);
    if (existing) {
        await db.delete(workspaces).where(eq(workspaces.ownerId, existing.id)); // cascades to boards...
        await db.delete(users).where(eq(users.id, existing.id));
    }

    const [user] = await db
        .insert(users)
        .values({
            email: SEED_EMAIL,
            name: "Seed User",
            passwordHash: await hashPassword("correct-horse-battery"),
            emailVerifiedAt: new Date(), // skip the email step for convenience
        })
        .returning();
    if (!user) throw new Error("Could not create seed user");

    const [workspace] = await db
        .insert(workspaces)
        .values({ name: "Seed Workspace", slug: makeSlug("Seed Workspace"), ownerId: user.id })
        .returning();
    if (!workspace) throw new Error("Could not create workspace");
    await db
        .insert(memberships)
        .values({ userId: user.id, workspaceId: workspace.id, role: "owner" });

    // Evenly spaced position keys we can reuse for every list/board.
    const listKeys = generateNKeysBetween(null, null, LISTS_PER_BOARD);
    const cardKeys = generateNKeysBetween(null, null, CARDS_PER_LIST);

    let firstBoardId = "";
    for (let b = 0; b < BOARD_COUNT; b++) {
        const [board] = await db
            .insert(boards)
            .values({ workspaceId: workspace.id, title: `Seed board ${b + 1}`, createdBy: user.id })
            .returning();
        if (!board) throw new Error("Could not create board");
        if (b === 0) firstBoardId = board.id;

        const listRows = await db
            .insert(lists)
            .values(
                listKeys.map((position, i) => ({
                    boardId: board.id,
                    title: `List ${i + 1}`,
                    position,
                })),
            )
            .returning();

        // Build all cards of this board, then insert in batches of 1000.
        const cardRows = listRows.flatMap((list) =>
            cardKeys.map((position, i) => ({
                boardId: board.id,
                listId: list.id,
                title: `Card ${i + 1}`,
                position,
                createdBy: user.id,
            })),
        );
        for (let i = 0; i < cardRows.length; i += 1000) {
            await db.insert(cards).values(cardRows.slice(i, i + 1000));
        }
    }

    console.log(`Seeded ${BOARD_COUNT * LISTS_PER_BOARD * CARDS_PER_LIST} cards.`);
    console.log(`Login: ${SEED_EMAIL} / correct-horse-battery`);
    console.log(`First board id (use it in EXPLAIN): ${firstBoardId}`);
}

main()
    .catch((err) => {
        console.error("Seeding failed:", err);
        process.exitCode = 1;
    })
    .finally(() => pool.end());
