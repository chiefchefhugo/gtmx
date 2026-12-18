import { inArray } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";

export type BulkPatch = { starred?: boolean; ownerId?: string | null; status?: (typeof S.accounts.$inferInsert)["status"] };

/** Applies one patch to many accounts; returns how many rows matched. */
export async function bulkUpdateAccounts(db: Db, ids: string[], patch: BulkPatch): Promise<number> {
  const rows = await db.update(S.accounts).set(patch).where(inArray(S.accounts.id, ids)).returning({ id: S.accounts.id });
  return rows.length;
}
