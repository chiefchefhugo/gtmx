/**
 * E2E database: a small invented seed in .data/e2e, then a calmer Today so new follow-ups
 * are visible in "Due back" (the seed has a fixed 44 key dates and 60 tasks).
 * Run with: PGLITE_DIR=.data/e2e tsx e2e/prepare-db.ts
 */
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { createDb } from "../src/server/db/create";

const dir = process.env.PGLITE_DIR ?? ".data/e2e";
if (!dir.includes("e2e")) throw new Error(`Refusing to reset a non-e2e database: ${dir}`);
rmSync(path.resolve(dir), { recursive: true, force: true });
execFileSync(process.execPath, ["--import", "tsx", "scripts/seed.ts"], {
  stdio: "inherit",
  env: { ...process.env, PGLITE_DIR: dir, SEED_ACCOUNTS: process.env.SEED_ACCOUNTS ?? "40" },
});

const db = await createDb({ pgliteDir: dir });
// Keep team requests and the two soonest future key dates; close everything else that is due.
await db.execute(sql`update tasks set status = 'done', completed_at = now() where type <> 'request'`);
await db.execute(
  sql`update key_dates set status = 'done' where id not in (select id from key_dates where status = 'open' and date >= current_date order by date limit 2)`,
);
await db.$close?.();
console.log(`e2e database ready in ${dir}`);
