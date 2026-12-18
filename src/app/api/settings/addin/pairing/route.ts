import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { createPairingCode } from "@/server/addin/tokens";

export const dynamic = "force-dynamic";

/** Owner session only: a new one-time code, valid for 10 minutes. */
export const POST = route(async () => {
  await requireSession();
  const { code, expiresAt } = await createPairingCode(await getDb());
  return json({ code, expiresAt: expiresAt.toISOString() });
});
