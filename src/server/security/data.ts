/**
 * GDPR tools: export everything GTMx holds as JSON, and delete it all.
 * Tables are discovered from the Drizzle schema, so tables added later are covered automatically.
 */
import { getTableName, is, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import type { Db } from "../db/create";
import * as schema from "../db/schema";

/** Secrets and sign-in state are never exported. */
const NOT_EXPORTED = new Set(["auth_owner", "auth_sessions", "oauth_tokens", "addin_pairings", "addin_tokens", "mcp_auth_codes", "mcp_tokens"]); // mcp stream: connector secrets (hashes) are not exported
/** Kept on delete so the app stays locked and the current device signed in. */
const KEPT_ON_DELETE = new Set(["auth_owner", "auth_sessions"]);

export const DELETE_CONFIRMATION = "DELETE MY DATA";

export function allTables(): { name: string; table: PgTable }[] {
  return (Object.values(schema) as unknown[])
    .filter((v): v is PgTable => is(v, PgTable))
    .map((table) => ({ name: getTableName(table), table }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function exportAll(db: Db, now = new Date()) {
  const tables: Record<string, unknown[]> = {};
  for (const { name, table } of allTables()) {
    if (NOT_EXPORTED.has(name)) continue;
    tables[name] = await db.select().from(table);
  }
  return {
    format: "gtmx-export",
    version: 1,
    exportedAt: now.toISOString(),
    note: "Everything GTMx stores about you and your accounts. Sign-in secrets and Microsoft tokens are left out.",
    tables,
  };
}

/** Deletes all data, Microsoft tokens included. Keeps the passphrase and the current session; signs out other devices. */
export async function deleteAll(db: Db, keepSessionId?: string): Promise<{ tables: string[] }> {
  const names = allTables()
    .map((t) => t.name)
    .filter((n) => !KEPT_ON_DELETE.has(n));
  await db.execute(sql.raw(`TRUNCATE TABLE ${names.map((n) => `"${n}"`).join(", ")} CASCADE`));
  await db.execute(
    keepSessionId ? sql`DELETE FROM auth_sessions WHERE id <> ${keepSessionId}` : sql`DELETE FROM auth_sessions`,
  );
  await db.execute(sql`UPDATE auth_owner SET microsoft_user_id = NULL`);
  return { tables: names };
}
