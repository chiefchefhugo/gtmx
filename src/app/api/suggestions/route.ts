import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseQuery, route } from "@/server/http";
import { getSuggestions } from "@/server/scoring/signals";

export const dynamic = "force-dynamic";

const Query = z.object({ limit: z.coerce.number().int().min(1).max(25).default(5) });

/** Next best contacts, with score, reason line, suggested channel and angle. */
export const GET = route(async (req) => {
  const { limit } = parseQuery(req.url, Query);
  return json({ items: await getSuggestions(await getDb(), new Date(), limit) });
});
