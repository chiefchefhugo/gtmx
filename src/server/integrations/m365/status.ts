import { like, sql } from "drizzle-orm";
import type { Db } from "../../db/create";
import { syncState } from "../../db/schema";
import { m365Mode } from "../../auth/config";
import { oauthConfig, SCOPES } from "./oauth";
import { connection } from "./tokens";

export type M365Status = {
  mode: "stub" | "graph";
  configured: boolean;
  connected: boolean;
  account: { email: string | null; name: string | null } | null;
  connectedAt: string | null;
  lastSyncAt: string | null;
  scopes: string[];
};

export async function m365Status(db: Db): Promise<M365Status> {
  const mode = m365Mode();
  const conn = await connection(db);
  const [last] = await db
    .select({ at: sql<Date | string | null>`max(${syncState.updatedAt})` })
    .from(syncState)
    .where(like(syncState.key, "m365:delta:%"));
  const lastSync = last?.at ? new Date(last.at).toISOString() : null;
  return {
    mode,
    configured: mode === "graph" && !!oauthConfig(),
    connected: mode === "graph" ? !!conn : false,
    account: conn ? { email: conn.accountEmail, name: conn.accountName } : null,
    connectedAt: conn?.connectedAt.toISOString() ?? null,
    lastSyncAt: lastSync,
    scopes: SCOPES,
  };
}
