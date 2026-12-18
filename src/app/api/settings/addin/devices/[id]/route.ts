import { getDb } from "@/server/db/client";
import { HttpError, json, requireUuid, route, type IdCtx } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { revokeAddinToken } from "@/server/addin/tokens";

export const dynamic = "force-dynamic";

export const DELETE = route(async (_req, { params }: IdCtx) => {
  await requireSession();
  const id = requireUuid((await params).id);
  if (!(await revokeAddinToken(await getDb(), id))) throw new HttpError(404, "Not found");
  return json({ ok: true });
});
