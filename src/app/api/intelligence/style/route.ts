import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { updateStyleCard } from "@/server/intelligence/style";

export const dynamic = "force-dynamic";

/** Rebuild the style card from sent mail (heuristic in stub mode, Sonnet 5.5 in anthropic mode). */
export const POST = route(async () => {
  const db = await getDb();
  const r = await updateStyleCard(db);
  return json(r);
});
