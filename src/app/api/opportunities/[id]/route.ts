import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { updateOpportunity } from "@/server/queries/pipeline";
import { OppFields } from "../../_lib/schemas";

export const dynamic = "force-dynamic";

const Patch = z.object(OppFields).partial().strict();

export const PATCH = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id);
  const patch = await parseJson(req, Patch);
  const row = await updateOpportunity(await getDb(), id, patch);
  if (!row) throw new HttpError(404, "Opportunity not found");
  return json(row);
});
