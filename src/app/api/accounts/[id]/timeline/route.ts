import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseQuery, requireUuid, route, type IdCtx } from "@/server/http";
import { getTimeline } from "@/server/queries/accounts";

export const dynamic = "force-dynamic";

const Query = z.object({
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const GET = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id);
  const q = parseQuery(req.url, Query);
  return json(await getTimeline(await getDb(), id, q));
});
