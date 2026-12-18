import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { listAddinDevices } from "@/server/addin/tokens";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  await requireSession();
  return json({ items: await listAddinDevices(await getDb()) });
});
