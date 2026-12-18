import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, route } from "@/server/http";
import { bulkUpdateAccounts } from "@/server/queries/accounts-bulk";
import * as S from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { BulkBody } from "./schema";

export const dynamic = "force-dynamic";

/** PATCH { ids: uuid[] (max 500), patch: { starred?, ownerId?, status? } } -> { updated } */
export const PATCH = route(async (req) => {
  const { ids, patch } = await parseJson(req, BulkBody);
  const db = await getDb();
  if (patch.ownerId) {
    const [t] = await db.select({ id: S.teammates.id }).from(S.teammates).where(eq(S.teammates.id, patch.ownerId));
    if (!t) throw new HttpError(400, "Unknown ownerId");
  }
  return json({ updated: await bulkUpdateAccounts(db, [...new Set(ids)], patch) });
});
