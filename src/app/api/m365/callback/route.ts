import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getDb } from "@/server/db/client";
import { route } from "@/server/http";
import { bindMicrosoft, getOwner } from "@/server/auth/owner";
import { OAUTH_COOKIE, openState, publicOrigin } from "@/server/auth/oauth-state";
import { currentSession, userAgent } from "@/server/auth/request";
import { createSession, sessionCookie } from "@/server/auth/session";
import { safeEqual } from "@/server/security/crypto";
import { createGraphM365 } from "@/server/integrations/m365/graph";
import { exchangeCode, oauthConfig } from "@/server/integrations/m365/oauth";
import { saveTokens } from "@/server/integrations/m365/tokens";

export const dynamic = "force-dynamic";

/** Microsoft redirects here after sign-in. Validates state, swaps the code (PKCE) and stores tokens encrypted. */
export const GET = route(async (req) => {
  const url = new URL(req.url);
  const origin = publicOrigin(req);
  const jar = await cookies();
  const st = openState(jar.get(OAUTH_COOKIE)?.value);
  jar.set({ name: OAUTH_COOKIE, value: "", path: "/api", maxAge: 0 });

  const back = (intent: string | undefined, status: string) =>
    NextResponse.redirect(new URL(intent === "signin" ? `/signin?error=${status}` : `/settings?m365=${status}`, origin), 303);

  const state = url.searchParams.get("state") ?? "";
  if (!st || !state || !safeEqual(state, st.state)) return back(st?.intent, "state");
  if (url.searchParams.get("error")) return back(st.intent, url.searchParams.get("error") === "access_denied" ? "denied" : "error");
  const code = url.searchParams.get("code");
  const cfg = oauthConfig();
  if (!code || !cfg) return back(st.intent, "error");

  let tokens;
  try {
    tokens = await exchangeCode(cfg, { code, verifier: st.verifier, redirectUri: st.redirectUri });
  } catch (e) {
    console.error("[m365] code exchange failed", (e as Error).message);
    return back(st.intent, "error");
  }
  const me = await createGraphM365({ getAccessToken: async () => tokens.accessToken }).profile();
  const db = await getDb();

  if (st.intent === "connect") {
    if (!(await currentSession())) return back("signin", "session");
    await saveTokens(db, tokens, me);
    await bindMicrosoft(db, me.id);
    return NextResponse.redirect(new URL("/settings?m365=connected", origin), 303);
  }

  // Sign in with Microsoft: the account must be the one the owner linked.
  const owner = await getOwner(db);
  if (!owner?.microsoftUserId || !safeEqual(owner.microsoftUserId, me.id)) return back("signin", "microsoft_mismatch");
  await saveTokens(db, tokens, me);
  const s = await createSession(db, { method: "microsoft", userAgent: await userAgent() });
  const res = NextResponse.redirect(new URL("/", origin), 303);
  res.cookies.set(sessionCookie(req, s.cookie, s.expiresAt));
  return res;
});
