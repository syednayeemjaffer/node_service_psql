import "dotenv/config";

import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema.ts";

const { Pool } = pg;

// Pool manages PostgreSQL connections for the application.
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// Drizzle uses the pool and schema to query PostgreSQL.
export const db = drizzle({
  client: pool,
  schema,
});