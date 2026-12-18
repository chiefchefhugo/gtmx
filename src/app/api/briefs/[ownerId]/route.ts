import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseQuery, requireUuid, route } from "@/server/http";
import { getOwnerBrief, resolvePeriod } from "@/server/queries/briefs";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ ownerId: string }> };
const Query = z.object({ period: z.string().optional(), from: z.string().optional(), to: z.string().optional() });

export const GET = route<Ctx>(async (req, { params }) => {
  const id = requireUuid((await params).ownerId);
  const q = parseQuery(req.url, Query);
  const brief = await getOwnerBrief(await getDb(), id, resolvePeriod(q.period, q.from, q.to));
  if (!brief) throw new HttpError(404, "Not found");
  return json(brief);
});
