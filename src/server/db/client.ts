import "server-only";
import { createDb, type Db } from "./create";

/**
 * App-wide database handle. One instance per process (kept on globalThis so
 * Next.js hot reload does not open a second PGlite on the same directory).
 */
const g = globalThis as unknown as { __gtmxDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  g.__gtmxDb ??= createDb();
  return g.__gtmxDb;
}
