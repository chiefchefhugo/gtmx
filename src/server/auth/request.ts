import "server-only";
import { cookies, headers } from "next/headers";
import { getDb } from "../db/client";
import { HttpError } from "../http";
import { authEnabled } from "./config";
import { readSessionCookie, validateSession, type SessionInfo } from "./session";

const OPEN: SessionInfo = { sessionId: "auth-off", method: "off", expiresAt: new Date(8.64e15) };

/**
 * The current session, or null. With GTMX_AUTH=off every request counts as the owner.
 * The proxy has already checked private routes; this is the in-handler check the Next.js
 * data-security guide asks for (defence in depth).
 */
export async function currentSession(): Promise<SessionInfo | null> {
  if (!authEnabled()) return OPEN;
  return validateSession(await getDb(), readSessionCookie(await cookies()));
}

export async function requireSession(): Promise<SessionInfo> {
  const s = await currentSession();
  if (!s) throw new HttpError(401, "Sign in required");
  return s;
}

export async function userAgent(): Promise<string | null> {
  return (await headers()).get("user-agent");
}
