import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { getAi } from "@/server/integrations/ai";

export const dynamic = "force-dynamic";

/** Month-to-date AI spend, call count and budget state, for Settings. */
export const GET = route(async () => {
  const db = await getDb();
  const ai = getAi(db);
  return json({ mode: ai.mode, ...(await ai.usage()) });
});
