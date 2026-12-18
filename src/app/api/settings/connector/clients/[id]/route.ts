import { getDb } from "@/server/db/client";
import { HttpError, json, requireUuid, route, type IdCtx } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { revokeGrant } from "@/server/mcp/oauth";

export const dynamic = "force-dynamic";

/** mcp stream: revoke one connected Claude (every access and refresh token of that connection stops working). */
export const DELETE = route(async (_req, { params }: IdCtx) => {
  await requireSession();
  const id = requireUuid((await params).id);
  if (!(await revokeGrant(await getDb(), id))) throw new HttpError(404, "Not found");
  return json({ ok: true });
});
