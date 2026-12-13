import { runMigrations } from "../db/migrator";
import { TEST_DATABASE_URL } from "./constants";

// Vitest calls the default export once, before any test file runs.
export default async function setup(): Promise<void> {
    await runMigrations(TEST_DATABASE_URL);
}
