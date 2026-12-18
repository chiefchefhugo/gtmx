/** Short-lived encrypted cookie carrying OAuth state + PKCE verifier between /connect and /callback. */
import { decrypt, deriveKey, encrypt, randomToken } from "../security/crypto";
import { isSecureRequest } from "./session";

export const OAUTH_COOKIE = "gtmx_oauth";
const TTL_MS = 10 * 60_000;

export type OAuthIntent = "connect" | "signin";
export type OAuthState = { state: string; verifier: string; intent: OAuthIntent; redirectUri: string; exp: number };

export function newState(intent: OAuthIntent, verifier: string, redirectUri: string, now = Date.now()): OAuthState {
  return { state: randomToken(24), verifier, intent, redirectUri, exp: now + TTL_MS };
}

export const sealState = (s: OAuthState) => encrypt(JSON.stringify(s), deriveKey("oauth-state"), OAUTH_COOKIE);

export function openState(value: string | undefined, now = Date.now()): OAuthState | null {
  if (!value) return null;
  try {
    const s = JSON.parse(decrypt(value, deriveKey("oauth-state"), OAUTH_COOKIE)) as OAuthState;
    return s.exp > now ? s : null;
  } catch {
    return null;
  }
}

export function stateCookie(req: { url: string; headers: Headers }, value: string) {
  return { name: OAUTH_COOKIE, value, httpOnly: true, secure: isSecureRequest(req), sameSite: "lax" as const, path: "/api", maxAge: TTL_MS / 1000 };
}

/** The origin users reach GTMx on: GTMX_PUBLIC_ORIGIN, else the forwarded or direct request origin. */
export function publicOrigin(req: { url: string; headers: Headers }, env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.GTMX_PUBLIC_ORIGIN?.split(",")[0]?.trim();
  if (configured) return configured.replace(/\/$/, "");
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (host) {
    const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? "https";
    return `${proto}://${host}`;
  }
  return new URL(req.url).origin;
}
