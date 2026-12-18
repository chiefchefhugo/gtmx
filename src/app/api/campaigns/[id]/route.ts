import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { getCampaign, updateCampaign } from "@/server/campaigns/store";

export const dynamic = "force-dynamic";

/** GET: the run sheet (campaign, driver, rows, progress, results). */
export const GET = route<IdCtx>(async (_req, { params }) => json(await getCampaign(await getDb(), requireUuid((await params).id, "Campaign not found"))));

/** PATCH: pause, resume (active), done; rename; change the angle or steer for drafts not yet written. */
export const PATCH = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id, "Campaign not found");
  const b = await parseJson(
    req,
    z.object({
      status: z.enum(["active", "paused", "done"]).optional(),
      name: z.string().trim().max(120).optional(),
      angle: z.string().max(40).nullish(),
      steer: z.string().max(1000).nullish(),
    }),
  );
  return json({ campaign: await updateCampaign(await getDb(), id, b) });
});
