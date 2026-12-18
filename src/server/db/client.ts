import "server-only";
import { createDb, type Db } from "./create";
import { ensureDefaultDrivers } from "../drivers/store";
import { ensureOwnerFromEnv } from "../deploy/owner-env";

/**
 * App-wide database handle. One instance per process (kept on globalThis so
 * Next.js hot reload does not open a second PGlite on the same directory).
 * First run installs the default business-driver preset (once; removing it sticks).
 * deploy: a configured GTMX_OWNER_PASSPHRASE becomes the owner passphrase if none is set yet
 * (normally already done by the build step, scripts/deploy-prepare.ts).
 */
const g = globalThis as unknown as { __gtmxDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  g.__gtmxDb ??= createDb().then(async (db) => {
    await ensureDefaultDrivers(db).catch((e) => console.error("Could not install default business drivers", e));
    if (process.env.GTMX_OWNER_PASSPHRASE) {
      // Runtime only fills a missing passphrase; the reset flag is honoured by the build step alone.
      await ensureOwnerFromEnv(db, { ...process.env, GTMX_OWNER_PASSPHRASE_RESET: undefined }).catch((e) => console.error("Could not apply GTMX_OWNER_PASSPHRASE", e));
    }
    return db;
  });
  // A failed connection must not be cached forever (serverless instances live on).
  g.__gtmxDb.catch(() => {
    g.__gtmxDb = undefined;
  });
  return g.__gtmxDb;
}
