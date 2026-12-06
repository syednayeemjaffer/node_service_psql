import "dotenv/config";

import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";

const { DATABASE_URL } = process.env;

if (!DATABASE_URL) {
  console.error("DATABASE_URL must be set to run migrations.");
  process.exit(1);
}

const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  connectionTimeoutMillis: 10_000,
  max: 1,
});

try {
  await migrate(drizzle({ client: pool }), {
    migrationsFolder: fileURLToPath(new URL("./drizzle", import.meta.url)),
  });
  console.log("Database migrations applied successfully.");
} catch (error) {
  console.error("Failed to apply database migrations:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
