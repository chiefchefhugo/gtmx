import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, requireUuid, route } from "@/server/http";
import { actOnItem, getProgress, getRunItem, setItemIncluded } from "@/server/campaigns/store";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; itemId: string }> };

/**
 * POST { action }: open (writes the draft the first time, one at a time), rewrite, skip, restore,
 * include (an overridable left-out row) or exclude. Returns the row, its draft and the progress.
 */
export const POST = route<Ctx>(async (req, { params }) => {
  const p = await params;
  const id = requireUuid(p.id, "Campaign not found");
  const itemId = requireUuid(p.itemId, "Row not found");
  const { action } = await parseJson(req, z.object({ action: z.enum(["open", "rewrite", "skip", "restore", "include", "exclude"]) }));
  const db = await getDb();
  if (action === "include" || action === "exclude") {
    await setItemIncluded(db, id, itemId, action === "include");
    const [item, progress] = await Promise.all([getRunItem(db, id, itemId), getProgress(db, id)]);
    return json({ status: "ok", item, draft: null, progress });
  }
  const out = await actOnItem(db, id, itemId, action);
  const [item, progress] = await Promise.all([getRunItem(db, id, itemId), getProgress(db, id)]);
  if (out.status !== "ok") return json({ status: "needs_research", item, missing: out.missing, progress }, { status: 422 });
  return json({ status: "ok", item, draft: out.draft, generated: out.generated, noteForSeller: out.noteForSeller, progress });
});
