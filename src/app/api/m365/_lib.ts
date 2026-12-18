import { NextResponse } from "next/server";
import { authorizeUrl, oauthConfig, pkcePair, redirectUriFor } from "@/server/integrations/m365/oauth";
import { newState, publicOrigin, sealState, stateCookie, type OAuthIntent } from "@/server/auth/oauth-state";
import { m365Mode } from "@/server/auth/config";

/** Redirects to Microsoft sign-in with a fresh state + PKCE pair kept in an encrypted cookie. */
export function startOAuth(req: Request, intent: OAuthIntent, failTo: string): NextResponse {
  const cfg = oauthConfig();
  const origin = publicOrigin(req);
  if (m365Mode() !== "graph" || !cfg) {
    return NextResponse.redirect(new URL(`${failTo}${failTo.includes("?") ? "&" : "?"}m365=not_configured`, origin), 303);
  }
  const { verifier, challenge } = pkcePair();
  const redirectUri = redirectUriFor(cfg, origin);
  const st = newState(intent, verifier, redirectUri);
  const res = NextResponse.redirect(
    authorizeUrl(cfg, { redirectUri, state: st.state, challenge, prompt: intent === "signin" ? "select_account" : undefined }),
    303,
  );
  res.cookies.set(stateCookie(req, sealState(st)));
  return res;
}
