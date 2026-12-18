import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseQuery, route } from "@/server/http";
import { listBriefOwners, resolvePeriod } from "@/server/queries/briefs";

export const dynamic = "force-dynamic";

const Query = z.object({ period: z.string().optional(), from: z.string().optional(), to: z.string().optional() });

/** Owners with account counts and activity in the period. */
export const GET = route(async (req) => {
  const q = parseQuery(req.url, Query);
  const period = resolvePeriod(q.period, q.from, q.to);
  return json({ period, items: await listBriefOwners(await getDb(), period) });
});
