import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { listReview, resolveReview } from "@/server/mail/review";

export const dynamic = "force-dynamic";

/**
 * Review tray: mail that could not be matched to an account, was classified with low confidence,
 * looks like prompt injection, or asks for a sensitive change. Each row carries `reviewReason`
 * and `inboundSecurity` (what was stripped, flags, pending proposals).
 */
export const GET = route(async () => json(await listReview(await getDb())));

const FIELDS = ["memory", "key_date", "follow_up", "do_not_contact", "contact_email", "contact_phone", "payment", "owner", "stage"] as const;

/** Link a reviewed message to an account (one tap), accept some of its proposals, or dismiss it. */
export const POST = route(async (req) => {
  const body = await parseJson(
    req,
    z.object({ interactionId: z.uuid(), accountId: z.uuid().nullable().optional(), dismiss: z.boolean().optional(), accept: z.array(z.enum(FIELDS)).max(9).optional() }),
  );
  const row = await resolveReview(await getDb(), body);
  return json(row ?? { ok: true });
});
