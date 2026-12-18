import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { createCampaign, listCampaigns } from "@/server/campaigns/store";
import { CreateBody } from "./_schema";

export const dynamic = "force-dynamic";

/** GET: every campaign with its progress. */
export const GET = route(async () => json({ items: await listCampaigns(await getDb()) }));

/** POST: create a campaign from an audience (driver or filter) with per-row overrides. Writes no drafts. */
export const POST = route(async (req) => {
  const b = await parseJson(req, CreateBody);
  const campaign = await createCampaign(await getDb(), { ...b, spec: { driverId: b.spec.driverId ?? null, filter: b.spec.filter ?? null } });
  return json({ campaign }, { status: 201 });
});
