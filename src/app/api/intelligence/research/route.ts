import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, route } from "@/server/http";
import { applyLocationSuggestions, runResearch } from "@/server/intelligence/research";

export const dynamic = "force-dynamic";

/**
 * Fetch public registry facts (PRH/YTJ, GLEIF) for an account and write a research brief.
 * `applyLocations: true` also adds the GLEIF subsidiary countries to account_locations.
 */
export const POST = route(async (req) => {
  const b = await parseJson(req, z.object({ accountId: z.uuid(), applyLocations: z.boolean().default(false) }));
  const db = await getDb();
  const [acc] = await db.select({ id: S.accounts.id }).from(S.accounts).where(eq(S.accounts.id, b.accountId));
  if (!acc) throw new HttpError(404, "Account not found");
  const r = await runResearch(db, b.accountId);
  const locationsAdded = b.applyLocations ? await applyLocationSuggestions(db, b.accountId, r.locationSuggestions) : 0;
  return json({ ...r, locationsAdded }, { status: r.status === "ok" ? 201 : 422 });
});
