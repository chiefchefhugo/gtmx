import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { getNoReplyDays, setNoReplyDays } from "@/server/followups/noreply";

export const dynamic = "force-dynamic";

/** stream: inbound. Follow-ups: business days before a sent email without a reply shows as "No reply". */
export const GET = route(async () => json({ noReplyDays: await getNoReplyDays(await getDb()) }));

export const PUT = route(async (req) => {
  const b = await parseJson(req, z.object({ noReplyDays: z.number().int().min(1).max(30) }));
  return json({ noReplyDays: await setNoReplyDays(await getDb(), b.noReplyDays) });
});
