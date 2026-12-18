import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseQuery, route } from "@/server/http";
import { getObjectionAnswers } from "@/server/library/objections";

export const dynamic = "force-dynamic";

const Query = z.object({ type: z.string().max(40), accountId: z.uuid().optional() });

export const GET = route(async (req) => {
  const q = parseQuery(req.url, Query);
  return json({ items: await getObjectionAnswers(await getDb(), q.type, q.accountId) });
});
