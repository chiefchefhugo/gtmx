import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { previewAudience } from "@/server/campaigns/audience";
import { Spec } from "../_schema";

export const dynamic = "force-dynamic";

/** POST: who an audience reaches, the best person at each account, and why rows are left out. Read-only. */
export const POST = route(async (req) => {
  const b = await parseJson(req, z.object({ spec: Spec }));
  return json(await previewAudience(await getDb(), { driverId: b.spec.driverId ?? null, filter: b.spec.filter ?? null }));
});
