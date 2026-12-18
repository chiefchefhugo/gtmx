import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { updateOpportunity } from "@/server/queries/pipeline";
import { OppFields } from "../../_lib/schemas";

export const dynamic = "force-dynamic";

// calls stream: optional `reason` is the one-line note stored in the stage history
const Patch = z.object(OppFields).partial().extend({ reason: z.string().trim().max(300).nullish() }).strict();

export const PATCH = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id);
  const { reason, ...patch } = await parseJson(req, Patch);
  const row = await updateOpportunity(await getDb(), id, patch, { reason });
  if (!row) throw new HttpError(404, "Opportunity not found");
  return json(row);
});
