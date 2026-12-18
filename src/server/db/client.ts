import "server-only";
import { createDb, type Db } from "./create";
import { ensureDefaultDrivers } from "../drivers/store";

/**
 * App-wide database handle. One instance per process (kept on globalThis so
 * Next.js hot reload does not open a second PGlite on the same directory).
 * First run installs the default business-driver preset (once; removing it sticks).
 */
const g = globalThis as unknown as { __gtmxDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  g.__gtmxDb ??= createDb().then(async (db) => {
    await ensureDefaultDrivers(db).catch((e) => console.error("Could not install default business drivers", e));
    return db;
  });
  return g.__gtmxDb;
}
