import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const { Pool } = pg;

// Where the generated .sql files live: apps/api/drizzle
// Built relative to THIS file so it works no matter where you run the command from.
const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

export async function runMigrations(databaseUrl: string): Promise<void> {
    // max:1 because migrations run one statement at a time anyway.
    const pool = new Pool({ connectionString: databaseUrl, max: 1 });
    try {
        await migrate(drizzle(pool), { migrationsFolder });
    } finally {
        await pool.end();
    }
}
