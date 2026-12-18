import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { getM365 } from "@/server/integrations/m365";
import { syncMeetings } from "@/server/calls/meetings";

export const dynamic = "force-dynamic";

const Body = z.object({ daysBack: z.number().int().min(0).max(60).default(7), daysAhead: z.number().int().min(0).max(90).default(21) }).default({ daysBack: 7, daysAhead: 21 });

/** Calendar sync: external attendees to contacts, opportunities at booked/held. Idempotent by event id. */
export const POST = route(async (req) => {
  const raw = await req.text();
  const b = raw ? await parseJson(new Request(req.url, { method: "POST", body: raw }), Body) : { daysBack: 7, daysAhead: 21 };
  const now = new Date();
  const r = await syncMeetings(await getDb(), getM365(), {
    start: new Date(now.getTime() - b.daysBack * 86_400_000),
    end: new Date(now.getTime() + b.daysAhead * 86_400_000),
    now,
  });
  return json(r);
});
