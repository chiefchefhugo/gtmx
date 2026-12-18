import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, requireUuid, route } from "@/server/http";
import { getProgress, getRunItem, markItemSent } from "@/server/campaigns/store";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; itemId: string }> };

/** The seller sent this row's message themselves: log it like Drafts does, optionally with a follow-up date. */
export const POST = route<Ctx>(async (req, { params }) => {
  const p = await params;
  const id = requireUuid(p.id, "Campaign not found");
  const itemId = requireUuid(p.itemId, "Row not found");
  const b = await parseJson(
    req,
    z.object({
      subject: z.string().max(300).nullish(),
      text: z.string().max(20_000).optional(),
      followUp: z.object({ date: z.iso.date(), reason: z.string().max(200).optional() }).nullish(),
    }),
  );
  const db = await getDb();
  const out = await markItemSent(db, id, itemId, { subject: b.subject, text: b.text, followUp: b.followUp ?? null });
  const [item, progress] = await Promise.all([getRunItem(db, id, itemId), getProgress(db, id)]);
  return json({ item, draft: out.draft, keyDate: out.keyDate, progress }, { status: 201 });
});
