import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { markSent } from "@/server/drafting/sent";

export const dynamic = "force-dynamic";

/**
 * The user sent the message themselves (Outlook, LinkedIn, phone). Logs the outbound
 * interaction, fingerprints it against repetition and optionally sets a follow-up key date.
 */
export const POST = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id, "Draft not found");
  const b = await parseJson(
    req,
    z.object({
      subject: z.string().max(300).nullish(),
      text: z.string().max(20_000).optional(),
      followUp: z
        .object({ date: z.iso.date(), reason: z.string().max(200).optional() })
        .nullish(),
    }),
  );
  const out = await markSent(await getDb(), id, { subject: b.subject, text: b.text, followUp: b.followUp ?? null });
  return json({ draft: out.draft, interactionId: out.interaction.id, keyDate: out.keyDate }, { status: 201 });
});
