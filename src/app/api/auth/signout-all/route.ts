import { cookies } from "next/headers";
import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { clearSessionCookies, revokeAllSessions } from "@/server/auth/session";

export const dynamic = "force-dynamic";

/** Sign out everywhere, this device included. */
export const POST = route(async () => {
  await requireSession();
  await revokeAllSessions(await getDb());
  clearSessionCookies(await cookies());
  return json({ ok: true });
});
