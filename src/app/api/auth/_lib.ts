import { cookies } from "next/headers";
import { setSessionCookie } from "@/server/auth/session";
import { clientKey, rateLimit, type RateResult } from "@/server/security/rate-limit";

/** Sign-in attempts: 5 per 15 minutes per client, 30 per 15 minutes overall (slows a distributed guesser). */
export function signinLimit(req: Request): RateResult {
  const perClient = rateLimit(`signin:${clientKey(req)}`, 5, 15 * 60_000);
  const global = rateLimit("signin:*", 30, 15 * 60_000);
  return perClient.ok ? global : perClient;
}

export async function startSession(req: Request, s: { cookie: string; expiresAt: Date }) {
  setSessionCookie(await cookies(), req, s.cookie, s.expiresAt);
}
