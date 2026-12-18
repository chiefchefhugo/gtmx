import path from "node:path";
import { mkdirSync } from "node:fs";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Schema = typeof schema;
/** Driver-agnostic Drizzle handle (PGlite locally, postgres-js against Supabase). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<PgQueryResultHKT, Schema> & { $close?: () => Promise<void> };

export type CreateDbOptions = {
  /** Postgres connection string. Defaults to DATABASE_URL. */
  url?: string;
  /** PGlite data dir, or "memory" for an in-memory database (tests). Defaults to PGLITE_DIR or .data/pglite. */
  pgliteDir?: string;
  /** Run migrations on start. Defaults to true for PGlite. */
  migrate?: boolean;
};

const MIGRATIONS = path.resolve(process.cwd(), "drizzle");

export async function createDb(opts: CreateDbOptions = {}): Promise<Db> {
  const url = opts.url ?? process.env.DATABASE_URL;
  if (url && !opts.pgliteDir) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const client = postgres(url, { max: 10, prepare: false });
    const db = drizzle(client, { schema }) as unknown as Db;
    if (opts.migrate) {
      const { migrate } = await import("drizzle-orm/postgres-js/migrator");
      await migrate(db as never, { migrationsFolder: MIGRATIONS });
    }
    db.$close = () => client.end();
    return db;
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const dir = opts.pgliteDir ?? process.env.PGLITE_DIR ?? ".data/pglite";
  let client;
  if (dir === "memory") {
    client = new PGlite();
  } else {
    // The data dir is chosen at runtime; tell Turbopack not to trace the whole project for it.
    const abs = path.resolve(/*turbopackIgnore: true*/ dir);
    mkdirSync(abs, { recursive: true });
    client = new PGlite(abs);
  }
  const db = drizzle(client, { schema }) as unknown as Db;
  if (opts.migrate ?? true) {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(db as never, { migrationsFolder: MIGRATIONS });
  }
  db.$close = () => client.close();
  return db;
}
