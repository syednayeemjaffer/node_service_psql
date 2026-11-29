import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  // Where generated migration files will go.
  out: "./drizzle",

  // The schema file that declares our tables.
  schema: "./db/schema.ts",

  dialect: "postgresql",

  // Connection used by Drizzle Kit when applying migrations.
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});