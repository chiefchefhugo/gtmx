import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseQuery, route } from "@/server/http";
import { search } from "@/server/queries/search";
import { isDemoMode, recordMilestone } from "@/server/onboarding/state"; // onboarding stream

export const dynamic = "force-dynamic";

const Query = z.object({ q: z.string().max(200).default(""), limit: z.coerce.number().int().min(1).max(25).default(8) });

export const GET = route(async (req) => {
  const q = parseQuery(req.url, Query);
  const db = await getDb();
  if (q.q.trim() && isDemoMode()) await recordMilestone(db, "palette"); // onboarding stream: ticks "Search with ⌘K"
  return json({ items: await search(db, q.q, q.limit) });
});
