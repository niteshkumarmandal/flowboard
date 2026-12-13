// apps/api/drizzle.config.ts
import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
    dialect: "postgresql",
    schema: "./src/db/schema.ts", // read the tables from here
    out: "./drizzle", // write migration SQL files here
    dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
