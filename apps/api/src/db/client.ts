import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "../config/env";
import * as schema from "./schema";

const { Pool } = pg;

// The pool: up to 10 reusable connection to Postgres.
export const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: 10,
});

// "db" is what we call to run queries. Passing {schema} lets drizzle know our tables.
export const db = drizzle(pool, { schema });

export type Db = typeof db;

// Inside db.transaction(async (tx) => {...}), "tx" has almost the same methods as "db".
// This type extracts tx's type, so we can write functions that accept either one.
export type DbTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbExecutor = Db | DbTransaction;
