/**
 * Claude connector configuration (mcp stream). Pure functions over env so they are unit tested.
 *
 * Verified against Claude's connector docs (Dec 2026, see docs/DECISIONS.md):
 *  - claude.ai on the web, Desktop, mobile and Cowork use one callback: https://claude.ai/api/mcp/auth_callback
 *  - Claude Code uses a loopback redirect on a random port (http://localhost:<port>/callback, http://127.0.0.1:<port>/callback)
 *  - Claude's published client identity is a Client ID Metadata Document hosted by Anthropic (Claude Code's is on https://claude.ai)
 */
export const MCP_PATH = "/api/mcp";
export const AUTHORIZE_PATH = "/oauth/authorize";

export const SCOPES = {
  read: "gtmx:read",
  drafts: "gtmx:drafts",
  log: "gtmx:log",
} as const;
export type Scope = (typeof SCOPES)[keyof typeof SCOPES];
export const ALL_SCOPES: Scope[] = [SCOPES.read, SCOPES.drafts, SCOPES.log];
/** What Claude asks for by default (and what the protected resource metadata advertises): logging is opt-in. */
export const DEFAULT_SCOPES: Scope[] = [SCOPES.read, SCOPES.drafts];

export const SCOPE_LABELS: Record<Scope, string> = {
  "gtmx:read": "Read your accounts, people, business drivers, past touches and writing style",
  "gtmx:drafts": "Check drafts and save them to GTMx as drafts for you to review",
  "gtmx:log": "Log calls, LinkedIn messages, meetings and notes on an account",
};

export const ACCESS_TTL_MS = 60 * 60_000; // 1 hour
export const REFRESH_TTL_MS = 30 * 86_400_000; // 30 days, rotated on every use
export const CODE_TTL_MS = 10 * 60_000;
/** A rotated refresh token used again within this window is refused quietly (parallel refresh); later it revokes the grant. */
export const REFRESH_REUSE_GRACE_MS = 30_000;
/** CIMD documents are re-fetched after a day. */
export const CIMD_TTL_MS = 86_400_000;

export const DEFAULT_REDIRECT_URIS = ["https://claude.ai/api/mcp/auth_callback", "http://localhost/callback", "http://127.0.0.1/callback"];
export const DEFAULT_CIMD_ORIGINS = ["https://claude.ai", "https://claude.com"];

const list = (v: string | undefined, fallback: string[]) => {
  const items = (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length ? items : fallback;
};

/** Redirect URIs a client may register or use. GTMX_MCP_REDIRECT_URIS (comma separated) replaces the default list. */
export const allowedRedirectUris = (env: NodeJS.ProcessEnv = process.env) => list(env.GTMX_MCP_REDIRECT_URIS, DEFAULT_REDIRECT_URIS);

/** Origins whose client_id URLs (Client ID Metadata Documents) are trusted. GTMX_MCP_CIMD_ORIGINS replaces the default. "off" disables CIMD. */
export function cimdOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  if (env.GTMX_MCP_CIMD_ORIGINS?.trim().toLowerCase() === "off") return [];
  return list(env.GTMX_MCP_CIMD_ORIGINS, DEFAULT_CIMD_ORIGINS).map((o) => o.replace(/\/$/, ""));
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isLoopback(uri: string): boolean {
  try {
    const u = new URL(uri);
    return u.protocol === "http:" && LOOPBACK.has(u.hostname);
  } catch {
    return false;
  }
}

/**
 * Exact match, except loopback URIs, which match with the port ignored (RFC 8252 section 7.3; Claude Code
 * picks a new port per session). Never matches on prefix, so https://claude.ai.evil.test/... is refused.
 */
export function redirectMatches(candidate: string, allowed: string): boolean {
  let c: URL, a: URL;
  try {
    c = new URL(candidate);
    a = new URL(allowed);
  } catch {
    return false;
  }
  if (c.hash || c.username || c.password) return false;
  if (isLoopback(allowed) && isLoopback(candidate)) {
    return c.hostname === a.hostname && c.pathname === a.pathname && c.search === a.search;
  }
  return candidate === allowed;
}

export const redirectAllowed = (uri: string, allowed: string[] = allowedRedirectUris()) => allowed.some((a) => redirectMatches(uri, a));

/** The public origin GTMx is reached at (GTMX_PUBLIC_ORIGIN first, then forwarded headers, then the request URL). */
export function publicOrigin(req: { url: string; headers: Headers }, env: NodeJS.ProcessEnv = process.env): string {
  const configured = (env.GTMX_PUBLIC_ORIGIN ?? "").split(",")[0]?.trim();
  if (configured) return configured.replace(/\/$/, "");
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (host) {
    const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || new URL(req.url).protocol.replace(":", "");
    return `${proto}://${host}`;
  }
  return new URL(req.url).origin;
}

export const resourceUrl = (origin: string) => `${origin}${MCP_PATH}`;
export const protectedResourceMetadataUrl = (origin: string) => `${origin}/.well-known/oauth-protected-resource${MCP_PATH}`;

/** Scopes from a space-separated string: known GTMx scopes only, offline_access ignored, deduplicated, stable order. */
export function parseScopes(s: string | null | undefined): Scope[] {
  const asked = new Set((s ?? "").split(/\s+/).filter(Boolean));
  return ALL_SCOPES.filter((x) => asked.has(x));
}

/** Unknown scopes in a request (offline_access is allowed and means "give me a refresh token", which we always do). */
export function unknownScopes(s: string | null | undefined): string[] {
  return (s ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .filter((x) => x !== "offline_access" && !(ALL_SCOPES as string[]).includes(x));
}

/** Which scope each tool needs. */
export const TOOL_SCOPES: Record<string, Scope> = {
  find_people: SCOPES.read,
  next_moves: SCOPES.read,
  get_writing_brief: SCOPES.read,
  check_draft: SCOPES.read,
  save_draft: SCOPES.drafts,
  log_touch: SCOPES.log,
};
