import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { logCall } from "@/server/calls/log";
import { CALL_OUTCOMES } from "@/server/calls/types";

export const dynamic = "force-dynamic";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Body = z.object({
  accountId: z.uuid(),
  contactId: z.uuid().nullish(),
  outcome: z.enum(CALL_OUTCOMES),
  summary: z.string().trim().min(1).max(1000),
  nextStep: z.string().trim().max(500).nullish(),
  transcript: z.string().trim().max(20000).nullish(),
  keyDate: z.object({ date: Day, reason: z.string().trim().max(300).nullish() }).nullish(),
  meeting: z.object({ date: Day, time: z.string().regex(/^\d{2}:\d{2}$/).nullish() }).nullish(),
  stage: z.enum(["booked", "held", "opportunity", "proposal"]).nullish(),
});

/** Save a reviewed call note: interaction, memory, key date, follow-up task, opportunity. */
export const POST = route(async (req) => {
  const b = await parseJson(req, Body);
  const r = await logCall(await getDb(), b);
  return json(
    { interactionId: r.interaction.id, memoryId: r.memoryId, keyDateId: r.keyDateId, taskId: r.taskId, opportunity: r.opportunity },
    { status: 201 },
  );
});
