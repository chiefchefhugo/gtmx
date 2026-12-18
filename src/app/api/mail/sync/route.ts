import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { getM365 } from "@/server/integrations/m365";
import { syncMail } from "@/server/mail/ingest";

export const dynamic = "force-dynamic";

/** Runs one mail sync. With GTMX_M365_MODE=stub this reads the fake in-memory mailbox only. */
export const POST = route(async () => {
  const m365 = getM365();
  return json({ mode: m365.mode, folders: await syncMail(await getDb(), m365) });
});
