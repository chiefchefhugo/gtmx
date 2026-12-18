import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { m365Status } from "@/server/integrations/m365/status";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  await requireSession();
  return json(await m365Status(await getDb()));
});
