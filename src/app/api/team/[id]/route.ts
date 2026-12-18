import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { updateTeammate } from "@/server/queries/team";
import { TeammateFields } from "../../_lib/schemas";

export const dynamic = "force-dynamic";

const Patch = z.object(TeammateFields).partial().strict();

export const PATCH = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id);
  const patch = await parseJson(req, Patch);
  const row = await updateTeammate(await getDb(), id, patch);
  if (!row) throw new HttpError(404, "Teammate not found");
  return json(row);
});
