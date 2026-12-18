import { getDb } from "@/server/db/client";
import { HttpError, json, requireUuid, route, type IdCtx } from "@/server/http";
import { rotateRequestToken } from "@/server/queries/team";

export const dynamic = "force-dynamic";

export const POST = route<IdCtx>(async (_req, { params }) => {
  const id = requireUuid((await params).id);
  const row = await rotateRequestToken(await getDb(), id);
  if (!row) throw new HttpError(404, "Teammate not found");
  return json(row);
});
