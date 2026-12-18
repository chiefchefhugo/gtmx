import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, route } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { DELETE_CONFIRMATION, deleteAll } from "@/server/security/data";

export const dynamic = "force-dynamic";

/** GDPR erasure. Requires the typed confirmation phrase. */
export const POST = route(async (req) => {
  const session = await requireSession();
  const { confirm } = await parseJson(req, z.object({ confirm: z.string() }));
  if (confirm.trim() !== DELETE_CONFIRMATION) throw new HttpError(400, `Type ${DELETE_CONFIRMATION} to confirm.`);
  const r = await deleteAll(await getDb(), session.sessionId);
  return json({ ok: true, deletedTables: r.tables.length });
});
