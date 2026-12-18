import { cookies } from "next/headers";
import { getDb } from "@/server/db/client";
import { json, route } from "@/server/http";
import { clearSessionCookies, readSessionCookie, revokeSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";

export const POST = route(async () => {
  const jar = await cookies();
  await revokeSession(await getDb(), readSessionCookie(jar));
  clearSessionCookies(jar);
  return json({ ok: true });
});
