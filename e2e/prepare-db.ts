/**
 * E2E database: a small invented seed, then a calmer Today so new follow-ups
 * are visible in "Follow-ups" (the seed has a fixed 44 key dates and 60 tasks).
 *   PGlite (default): PGLITE_DIR=.data/e2e tsx e2e/prepare-db.ts
 *   Postgres (deploy rehearsal): E2E_DATABASE_URL=postgres://.../gtmx_e2e tsx e2e/prepare-db.ts
 *     The database name must contain "e2e"; it is wiped, migrated and seeded.
 */
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { createDb } from "../src/server/db/create";

const pgUrl = process.env.E2E_DATABASE_URL;
const seedEnv: NodeJS.ProcessEnv = { ...process.env, SEED_ACCOUNTS: process.env.SEED_ACCOUNTS ?? "40" };
let db;

if (pgUrl) {
  if (!/e2e/.test(new URL(pgUrl).pathname)) throw new Error(`Refusing to reset a non-e2e database: ${new URL(pgUrl).pathname}`);
  const wipe = await createDb({ url: pgUrl, max: 1 });
  await wipe.execute(sql.raw("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;"));
  await wipe.$close?.();
  delete seedEnv.PGLITE_DIR;
  seedEnv.DATABASE_URL = pgUrl;
  execFileSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], { stdio: "inherit", env: seedEnv });
  execFileSync(process.execPath, ["--import", "tsx", "scripts/seed.ts"], { stdio: "inherit", env: seedEnv });
  db = await createDb({ url: pgUrl });
} else {
  const dir = process.env.PGLITE_DIR ?? ".data/e2e";
  if (!dir.includes("e2e")) throw new Error(`Refusing to reset a non-e2e database: ${dir}`);
  rmSync(path.resolve(dir), { recursive: true, force: true });
  execFileSync(process.execPath, ["--import", "tsx", "scripts/seed.ts"], { stdio: "inherit", env: { ...seedEnv, PGLITE_DIR: dir } });
  db = await createDb({ pgliteDir: dir });
}

// Keep team requests and the two soonest future key dates; close everything else that is due.
await db.execute(sql`update tasks set status = 'done', completed_at = now() where type <> 'request'`);
await db.execute(
  sql`update key_dates set status = 'done' where id not in (select id from key_dates where status = 'open' and date >= current_date order by date limit 2)`,
);
await db.$close?.();
console.log(`e2e database ready (${pgUrl ? "postgres" : "pglite"})`);
