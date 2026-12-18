import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { bindMicrosoft } from "@/server/auth/owner";
import { requireSession } from "@/server/auth/request";
import { deleteTokens } from "@/server/integrations/m365/tokens";

export const dynamic = "force-dynamic";

/** Deletes the stored Microsoft tokens and the Microsoft sign-in link. Synced history stays (delete it under Data). */
export const POST = route(async () => {
  await requireSession();
  const db = await getDb();
  await deleteTokens(db);
  await bindMicrosoft(db, null);
  return json({ ok: true });
});
