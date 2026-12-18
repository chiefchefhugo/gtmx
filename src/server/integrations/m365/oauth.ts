/**
 * Microsoft identity platform: OAuth 2.0 authorization code flow with PKCE, single tenant.
 * Hand-rolled with fetch rather than @azure/msal-node: we need exactly three calls (authorize URL,
 * code exchange, refresh), we store tokens ourselves (encrypted in Postgres, not MSAL's cache), and the
 * result has no new dependency and is mockable in tests.
 *
 * Env: GTMX_M365_TENANT_ID, GTMX_M365_CLIENT_ID, optional GTMX_M365_CLIENT_SECRET (confidential "Web"
 * registration; leave unset for a public client), optional GTMX_M365_REDIRECT_URI.
 */
import { createHash, randomBytes } from "node:crypto";

export const SCOPES = ["Mail.Read", "Calendars.ReadBasic", "User.ReadBasic.All", "offline_access"];

export type OAuthConfig = { tenantId: string; clientId: string; clientSecret?: string; redirectUri?: string };

export function oauthConfig(env: NodeJS.ProcessEnv = process.env): OAuthConfig | null {
  const tenantId = env.GTMX_M365_TENANT_ID?.trim();
  const clientId = env.GTMX_M365_CLIENT_ID?.trim();
  if (!tenantId || !clientId) return null;
  return { tenantId, clientId, clientSecret: env.GTMX_M365_CLIENT_SECRET?.trim() || undefined, redirectUri: env.GTMX_M365_REDIRECT_URI?.trim() || undefined };
}

export const redirectUriFor = (cfg: OAuthConfig, origin: string) => cfg.redirectUri ?? `${origin}/api/m365/callback`;

const authority = (cfg: OAuthConfig) => `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0`;

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function authorizeUrl(cfg: OAuthConfig, p: { redirectUri: string; state: string; challenge: string; prompt?: string; loginHint?: string }): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: "code",
    redirect_uri: p.redirectUri,
    response_mode: "query",
    scope: SCOPES.join(" "),
    state: p.state,
    code_challenge: p.challenge,
    code_challenge_method: "S256",
  });
  if (p.prompt) q.set("prompt", p.prompt);
  if (p.loginHint) q.set("login_hint", p.loginHint);
  return `${authority(cfg)}/authorize?${q}`;
}

export type TokenSet = { accessToken: string; refreshToken?: string; expiresAt: Date; scopes: string };

export class OAuthError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

async function tokenRequest(cfg: OAuthConfig, params: Record<string, string>, f: typeof fetch, now: Date): Promise<TokenSet> {
  const body = new URLSearchParams({ client_id: cfg.clientId, scope: SCOPES.join(" "), ...params });
  if (cfg.clientSecret) body.set("client_secret", cfg.clientSecret);
  const res = await f(`${authority(cfg)}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  const j = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !j.access_token) {
    // error_description can echo request details; keep only its first line.
    throw new OAuthError(j.error ?? `http_${res.status}`, (j.error_description ?? "Token request failed").split(/\r?\n/)[0]);
  }
  return {
    accessToken: j.access_token,
    refreshToken: j.refresh_token,
    expiresAt: new Date(now.getTime() + (j.expires_in ?? 3600) * 1000),
    scopes: j.scope ?? SCOPES.join(" "),
  };
}

export function exchangeCode(cfg: OAuthConfig, p: { code: string; verifier: string; redirectUri: string }, f: typeof fetch = fetch, now = new Date()) {
  return tokenRequest(cfg, { grant_type: "authorization_code", code: p.code, code_verifier: p.verifier, redirect_uri: p.redirectUri }, f, now);
}

export function refreshTokens(cfg: OAuthConfig, refreshToken: string, f: typeof fetch = fetch, now = new Date()) {
  return tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: refreshToken }, f, now);
}
