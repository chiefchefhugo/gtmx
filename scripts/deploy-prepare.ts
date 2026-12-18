/**
 * Build step for hosted deploys (Vercel runs `pnpm run vercel-build` = this script, then `next build`).
 *
 *  1. No database connected yet: say so and let the build finish. The deployed site shows a
 *     "one step left" page until Neon is connected and the project is redeployed.
 *  2. Apply migrations over the direct (unpooled) URL, under an advisory lock so two builds never race.
 *  3. Owner passphrase from GTMX_OWNER_PASSPHRASE (only if none is set yet, or with GTMX_OWNER_PASSPHRASE_RESET=1).
 *  4. GTMX_DEMO=1: seed invented demo data ONCE, into an empty database. A marker row in app_settings
 *     means redeploys never reseed, never wipe, even after you delete the demo accounts.
 *
 * Preview deployments skip all of this (see below).
 * Never fails the build for a missing secret or passphrase: the running app explains what to add.
 */
import { count, eq, sql } from "drizzle-orm";
import path from "node:path";
import { createDb, type Db } from "../src/server/db/create";
import * as S from "../src/server/db/schema";
import { hostedConfigProblems, isHosted, migrationUrl } from "../src/server/deploy/env";
import { ensureOwnerFromEnv } from "../src/server/deploy/owner-env";
import { insertSeed } from "./seed-core";

const LOCK_ID = 7_406_118_201; // any constant; shared by every GTMx build
const DEMO_KEY = "deploy.demoSeededAt";
const log = (m: string) => console.log(`[gtmx deploy] ${m}`);

async function main() {
  const url = migrationUrl();
  if (!url) {
    if (isHosted()) {
      log("No database connected yet (DATABASE_URL is not set). The build continues;");
      log("next: Storage tab -> add Neon -> connect it to this project -> Redeploy. See docs/DEPLOY.md.");
    } else {
      log("No DATABASE_URL: skipping (local PGlite migrates itself on start).");
    }
    return;
  }

  for (const p of hostedConfigProblems()) if (isHosted()) log(`warning: ${p}`);

  // Preview deployments (pull requests) may share the production database: never migrate or seed it from
  // unmerged code. Set GTMX_PREPARE_PREVIEW=1 when previews get their own Neon branch.
  if (process.env.VERCEL_ENV === "preview" && process.env.GTMX_PREPARE_PREVIEW !== "1") {
    log("Preview deployment: skipping migrations and seeding (production database stays untouched).");
    return;
  }

  const db = (await createDb({ url, migrate: false, max: 1 })) as Db;
  try {
    await db.execute(sql`select pg_advisory_lock(${LOCK_ID})`);
    try {
      const { migrate } = await import("drizzle-orm/postgres-js/migrator");
      await migrate(db as never, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
      log("Migrations applied.");

      const owner = await ensureOwnerFromEnv(db);
      if (owner.result === "set") log("Owner passphrase set from GTMX_OWNER_PASSPHRASE. You can now remove that variable.");
      else if (owner.result === "reset") log("Owner passphrase reset from GTMX_OWNER_PASSPHRASE; all devices signed out. Remove GTMX_OWNER_PASSPHRASE_RESET now.");
      else if (owner.result === "missing") log("warning: no owner passphrase yet. Add GTMX_OWNER_PASSPHRASE and redeploy.");
      else if (owner.result === "invalid") log(`warning: ${owner.problem}`);
      else log("Owner passphrase already set (unchanged).");

      if (process.env.GTMX_DEMO === "1") await seedDemoOnce(db);
      else log("GTMX_DEMO is not 1: no demo data.");
    } finally {
      await db.execute(sql`select pg_advisory_unlock(${LOCK_ID})`);
    }
  } finally {
    await db.$close?.();
  }
}

async function seedDemoOnce(db: Db) {
  const n = Math.max(10, Math.min(5000, Number(process.env.GTMX_DEMO_ACCOUNTS ?? 600) || 600));
  await db.transaction(async (txRaw) => {
    const tx = txRaw as unknown as Db;
    const [marker] = await tx.select().from(S.appSettings).where(eq(S.appSettings.key, DEMO_KEY));
    if (marker) {
      log("Demo data was seeded before: not touching it.");
      return;
    }
    const [{ c }] = await tx.select({ c: count() }).from(S.accounts);
    if (c === 0) {
      log(`Seeding ${n} invented demo accounts (once)...`);
      await insertSeed(tx, n, log);
    } else {
      log(`Database already has ${c} accounts: no demo data added.`);
    }
    await tx.insert(S.appSettings).values({ key: DEMO_KEY, value: new Date().toISOString() }).onConflictDoNothing();
  });
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error("[gtmx deploy] failed:", e);
    process.exit(1);
  },
);
