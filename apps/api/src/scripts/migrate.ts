import { env } from "../config/env";
import { runMigrations } from "../db/migrator";

async function main() {
    console.log("Running migrations...");
    await runMigrations(env.DATABASE_URL);
    console.log("Migrations complete");
}

main().catch((err) => {
    console.error("Migration failed: ", err);
    process.exit(1);
});
