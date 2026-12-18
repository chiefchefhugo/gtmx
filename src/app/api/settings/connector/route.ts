import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { audit, connectorEnabled, listConnections, revokeAllConnections, setConnectorEnabled } from "@/server/mcp/oauth";

export const dynamic = "force-dynamic";

/** mcp stream: Settings → Claude connector: on/off and connected clients. */
export const GET = route(async () => {
  await requireSession();
  const db = await getDb();
  return json({ enabled: await connectorEnabled(db), clients: await listConnections(db) });
});

const Body = z.object({ enabled: z.boolean(), revokeAll: z.boolean().optional() });

export const PATCH = route(async (req) => {
  await requireSession();
  const b = await parseJson(req, Body);
  const db = await getDb();
  await setConnectorEnabled(db, b.enabled);
  if (b.revokeAll) await revokeAllConnections(db);
  await audit(db, { event: b.enabled ? "enable" : "disable", status: "ok" });
  return json({ enabled: b.enabled, clients: await listConnections(db) });
});
