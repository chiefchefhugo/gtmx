/**
 * OAuth 2.1 authorization server for exactly one protected resource: GTMx's MCP endpoint (/api/mcp).
 *
 * - Public clients only (token_endpoint_auth_method "none"), PKCE S256 mandatory, no implicit or password grants.
 * - Clients: Dynamic Client Registration (RFC 7591) or a Client ID Metadata Document from a trusted origin (claude.ai).
 *   Redirect URIs are limited to Claude's callback (and Claude Code's loopback), configurable via env.
 * - The resource owner is GTMx's single owner: the consent screen requires the normal GTMx session.
 * - Codes and tokens are random, stored as SHA-256 only. Access tokens live 1 hour; refresh tokens 30 days and
 *   rotate on every use (reuse after a short grace revokes the whole connection).
 * - Tokens are audience-bound to the resource URL (RFC 8707) and checked on every MCP request.
 * No content is logged: the audit trail holds events, ids and outcomes.
 */
import { createHash } from "node:crypto";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { randomToken } from "../security/crypto";
import {
  ACCESS_TTL_MS,
  CIMD_TTL_MS,
  CODE_TTL_MS,
  DEFAULT_SCOPES,
  REFRESH_REUSE_GRACE_MS,
  REFRESH_TTL_MS,
  allowedRedirectUris,
  cimdOrigins,
  isLoopback,
  parseScopes,
  redirectAllowed,
  redirectMatches,
  resourceUrl,
  unknownScopes,
  type Scope,
} from "./config";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const b64url = (buf: Buffer) => buf.toString("base64url");

export const ACCESS_PREFIX = "gtmxm_at_";
export const REFRESH_PREFIX = "gtmxm_rt_";
const CODE_PREFIX = "gtmxm_ac_";

export class OAuthError extends Error {
  constructor(
    public error: string,
    public description: string,
    public status = 400,
  ) {
    super(description);
    this.name = "OAuthError";
  }
}

// ---------------------------------------------------------------- on/off switch

const ENABLED_KEY = "mcp_connector_enabled";

/** The Settings toggle. On by default: the connector still needs a sign-in and an explicit approval per client. */
export async function connectorEnabled(db: Db): Promise<boolean> {
  const [row] = await db.select().from(S.appSettings).where(eq(S.appSettings.key, ENABLED_KEY));
  return row ? row.value !== false : true;
}

export async function setConnectorEnabled(db: Db, enabled: boolean): Promise<void> {
  await db
    .insert(S.appSettings)
    .values({ key: ENABLED_KEY, value: enabled })
    .onConflictDoUpdate({ target: S.appSettings.key, set: { value: enabled, updatedAt: new Date() } });
}

// ---------------------------------------------------------------- audit

export async function audit(db: Db, row: { event: string; status: "ok" | "denied" | "error"; grantId?: string | null; clientName?: string | null; detail?: string | null }, now = new Date()) {
  await db
    .insert(S.mcpAudit)
    .values({ at: now, event: row.event.slice(0, 60), status: row.status, grantId: row.grantId ?? null, clientName: row.clientName?.slice(0, 100) ?? null, detail: row.detail?.slice(0, 200) ?? null })
    .catch((e) => console.error("[mcp] audit write failed", e));
}

// ---------------------------------------------------------------- clients

export type Client = { clientId: string; clientName: string; redirectUris: string[]; kind: "dcr" | "cimd" };

const cleanName = (s: unknown, fallback: string) =>
  typeof s === "string" && s.trim()
    ? s
        .replace(/[\u0000-\u001f\u007f<>]/g, "")
        .trim()
        .slice(0, 80)
    : fallback;

/** RFC 7591 registration. Public clients only; every redirect URI must be one of the allowed Claude callbacks. */
export async function registerClient(db: Db, body: unknown, now = new Date()) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new OAuthError("invalid_client_metadata", "Body must be a JSON object");
  const m = body as Record<string, unknown>;
  const uris = m.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || uris.some((u) => typeof u !== "string" || u.length > 500)) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uris must be a non-empty list of URLs");
  }
  const allowed = allowedRedirectUris();
  const bad = (uris as string[]).filter((u) => !redirectAllowed(u, allowed));
  if (bad.length) throw new OAuthError("invalid_redirect_uri", `Redirect URI not allowed for this server: ${bad[0].slice(0, 120)}`);
  const method = m.token_endpoint_auth_method ?? "none";
  if (method !== "none") throw new OAuthError("invalid_client_metadata", "Only public clients (token_endpoint_auth_method \"none\") with PKCE are supported");
  const grants = (m.grant_types as unknown[] | undefined) ?? ["authorization_code", "refresh_token"];
  if (!Array.isArray(grants) || grants.some((g) => g !== "authorization_code" && g !== "refresh_token")) {
    throw new OAuthError("invalid_client_metadata", "grant_types may only contain authorization_code and refresh_token");
  }
  const responses = (m.response_types as unknown[] | undefined) ?? ["code"];
  if (!Array.isArray(responses) || responses.some((r) => r !== "code")) throw new OAuthError("invalid_client_metadata", "response_types may only contain code");
  const clientName = cleanName(m.client_name, "MCP client");
  const clientId = `gtmxc_${randomToken(18)}`;
  await db.insert(S.mcpClients).values({ clientId, kind: "dcr", clientName, redirectUris: uris as string[], createdAt: now });
  await audit(db, { event: "register", status: "ok", clientName, detail: clientId.slice(0, 12) }, now);
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(now.getTime() / 1000),
    client_name: clientName,
    redirect_uris: uris as string[],
    grant_types: grants as string[],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

function cimdUrl(clientId: string): URL | null {
  if (!clientId.startsWith("https://")) return null;
  try {
    const u = new URL(clientId);
    if (u.hash || u.username || u.password || u.pathname === "/") return null;
    return cimdOrigins().includes(u.origin) ? u : null;
  } catch {
    return null;
  }
}

/** Fetches a Client ID Metadata Document (5 s, 32 KB, no redirects) and checks it names itself. */
async function fetchCimd(url: URL, fetchImpl: FetchLike): Promise<{ clientName: string; redirectUris: string[] }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetchImpl(url.toString(), { headers: { Accept: "application/json" }, redirect: "error", signal: ctrl.signal });
    if (!res.ok) throw new OAuthError("invalid_client", "Client metadata document could not be fetched");
    const text = await res.text();
    if (text.length > 32_768) throw new OAuthError("invalid_client", "Client metadata document is too large");
    const doc = JSON.parse(text) as Record<string, unknown>;
    if (doc.client_id !== url.toString()) throw new OAuthError("invalid_client", "Client metadata document does not match its client_id");
    const uris = doc.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.some((u) => typeof u !== "string")) throw new OAuthError("invalid_client", "Client metadata document has no redirect_uris");
    if (doc.token_endpoint_auth_method && doc.token_endpoint_auth_method !== "none") throw new OAuthError("invalid_client", "Only public clients are supported");
    return { clientName: cleanName(doc.client_name, url.host), redirectUris: uris as string[] };
  } catch (e) {
    if (e instanceof OAuthError) throw e;
    throw new OAuthError("invalid_client", "Client metadata document could not be read");
  } finally {
    clearTimeout(timer);
  }
}

/** A registered client, or a CIMD client from a trusted origin (fetched once a day). Null when unknown. */
export async function resolveClient(db: Db, clientId: string, opts: { fetch?: FetchLike; now?: Date } = {}): Promise<Client | null> {
  if (!clientId || clientId.length > 500) return null;
  const now = opts.now ?? new Date();
  const [row] = await db.select().from(S.mcpClients).where(eq(S.mcpClients.clientId, clientId));
  const url = cimdUrl(clientId);
  if (url) {
    if (row && row.fetchedAt && now.getTime() - row.fetchedAt.getTime() < CIMD_TTL_MS) {
      return { clientId, clientName: row.clientName, redirectUris: row.redirectUris, kind: "cimd" };
    }
    const doc = await fetchCimd(url, opts.fetch ?? fetch);
    await db
      .insert(S.mcpClients)
      .values({ clientId, kind: "cimd", clientName: doc.clientName, redirectUris: doc.redirectUris, fetchedAt: now })
      .onConflictDoUpdate({ target: S.mcpClients.clientId, set: { clientName: doc.clientName, redirectUris: doc.redirectUris, fetchedAt: now } });
    return { clientId, clientName: doc.clientName, redirectUris: doc.redirectUris, kind: "cimd" };
  }
  if (!row || row.kind !== "dcr") return null;
  return { clientId, clientName: row.clientName, redirectUris: row.redirectUris, kind: "dcr" };
}

// ---------------------------------------------------------------- authorization request

export type AuthorizeParams = Partial<Record<"client_id" | "redirect_uri" | "response_type" | "code_challenge" | "code_challenge_method" | "scope" | "state" | "resource", string>>;

export type ValidAuthorize = {
  client: Client;
  redirectUri: string;
  redirectHost: string;
  state: string | null;
  codeChallenge: string;
  scopes: Scope[];
  resource: string;
  /** The code goes to a local app on this computer (Claude Code): the consent screen warns. */
  loopback: boolean;
};

export type AuthorizeCheck =
  | { ok: true; value: ValidAuthorize }
  /** redirect is set only once the client and redirect URI are verified; otherwise the error is shown on the page. */
  | { ok: false; error: string; description: string; redirect?: string };

const CHALLENGE_RE = /^[A-Za-z0-9_-]{43,128}$/;
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;

/** Canonical form for comparing resource URLs: lower-case scheme and host, no trailing slash, no fragment. */
export function canonicalResource(s: string): string | null {
  try {
    const u = new URL(s);
    if (u.hash) return null;
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/$/, "")}${u.search}`.toLowerCase();
  } catch {
    return null;
  }
}

export function errorRedirect(redirectUri: string, issuer: string, error: string, description: string, state: string | null): string {
  const u = new URL(redirectUri);
  u.searchParams.set("error", error);
  u.searchParams.set("error_description", description);
  if (state) u.searchParams.set("state", state);
  u.searchParams.set("iss", issuer);
  return u.toString();
}

export async function validateAuthorize(db: Db, p: AuthorizeParams, origin: string, opts: { fetch?: FetchLike; now?: Date } = {}): Promise<AuthorizeCheck> {
  const clientId = p.client_id?.trim() ?? "";
  if (!clientId) return { ok: false, error: "invalid_request", description: "client_id is missing" };
  let client: Client | null;
  try {
    client = await resolveClient(db, clientId, opts);
  } catch (e) {
    return { ok: false, error: "invalid_client", description: e instanceof OAuthError ? e.description : "Unknown client" };
  }
  if (!client) return { ok: false, error: "invalid_client", description: "This app is not registered with GTMx. Remove the connector in Claude and add it again." };
  const redirectUri = p.redirect_uri?.trim() ?? "";
  if (!redirectUri) return { ok: false, error: "invalid_request", description: "redirect_uri is missing" };
  // Both lists must allow it: the client's own registration (or metadata document) and GTMx's allow-list.
  if (!client.redirectUris.some((r) => redirectMatches(redirectUri, r)) || !redirectAllowed(redirectUri)) {
    return { ok: false, error: "invalid_request", description: "This redirect address is not allowed. GTMx only sends codes back to Claude." };
  }
  const state = p.state ?? null;
  const fail = (error: string, description: string): AuthorizeCheck => ({ ok: false, error, description, redirect: errorRedirect(redirectUri, origin, error, description, state) });
  if (p.response_type !== "code") return fail("unsupported_response_type", "Only response_type=code is supported");
  if (!p.code_challenge || !CHALLENGE_RE.test(p.code_challenge)) return fail("invalid_request", "PKCE code_challenge is required");
  if (p.code_challenge_method !== "S256") return fail("invalid_request", "PKCE code_challenge_method must be S256");
  const unknown = unknownScopes(p.scope);
  if (unknown.length) return fail("invalid_scope", `Unknown scope: ${unknown[0].slice(0, 40)}`);
  const asked = parseScopes(p.scope);
  const scopes = asked.length ? asked : DEFAULT_SCOPES;
  const expected = resourceUrl(origin);
  if (p.resource && canonicalResource(p.resource) !== canonicalResource(expected)) return fail("invalid_target", "This server only issues tokens for its own MCP endpoint");
  const host = new URL(redirectUri).host;
  return {
    ok: true,
    value: { client, redirectUri, redirectHost: host, state, codeChallenge: p.code_challenge, scopes, resource: expected, loopback: isLoopback(redirectUri) },
  };
}

/** The owner approved: one grant (a connection) and a single-use code. Returns where to send the browser. */
export async function approve(db: Db, v: ValidAuthorize, granted: Scope[], issuer: string, now = new Date()): Promise<string> {
  const scopes = v.scopes.filter((s) => granted.includes(s));
  if (!scopes.length) throw new OAuthError("invalid_scope", "Choose at least one permission");
  const code = CODE_PREFIX + randomToken(32);
  const grantId = await db.transaction(async (tx) => {
    const [g] = await tx
      .insert(S.mcpGrants)
      .values({ clientId: v.client.clientId, clientName: v.client.clientName, redirectHost: v.redirectHost, scope: scopes.join(" "), resource: v.resource, createdAt: now })
      .returning({ id: S.mcpGrants.id });
    await tx.insert(S.mcpAuthCodes).values({
      codeHash: sha256(code),
      grantId: g.id,
      clientId: v.client.clientId,
      redirectUri: v.redirectUri,
      codeChallenge: v.codeChallenge,
      expiresAt: new Date(now.getTime() + CODE_TTL_MS),
      createdAt: now,
    });
    return g.id;
  });
  await db.delete(S.mcpAuthCodes).where(lt(S.mcpAuthCodes.expiresAt, new Date(now.getTime() - 86_400_000)));
  await audit(db, { event: "authorize", status: "ok", grantId, clientName: v.client.clientName, detail: scopes.join(" ") }, now);
  const u = new URL(v.redirectUri);
  u.searchParams.set("code", code);
  if (v.state) u.searchParams.set("state", v.state);
  u.searchParams.set("iss", issuer);
  return u.toString();
}

export async function deny(db: Db, v: ValidAuthorize, issuer: string, now = new Date()): Promise<string> {
  await audit(db, { event: "deny", status: "denied", clientName: v.client.clientName }, now);
  return errorRedirect(v.redirectUri, issuer, "access_denied", "The GTMx owner declined", v.state);
}

// ---------------------------------------------------------------- tokens

export type TokenResponse = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

async function issuePair(db: Db, grant: { id: string; scope: string }, now: Date): Promise<TokenResponse> {
  const access = ACCESS_PREFIX + randomToken(32);
  const refresh = REFRESH_PREFIX + randomToken(32);
  await db.insert(S.mcpTokens).values([
    { grantId: grant.id, kind: "access", tokenHash: sha256(access), expiresAt: new Date(now.getTime() + ACCESS_TTL_MS), createdAt: now },
    { grantId: grant.id, kind: "refresh", tokenHash: sha256(refresh), expiresAt: new Date(now.getTime() + REFRESH_TTL_MS), createdAt: now },
  ]);
  // Housekeeping: expired tokens of this grant go.
  await db.delete(S.mcpTokens).where(and(eq(S.mcpTokens.grantId, grant.id), lt(S.mcpTokens.expiresAt, now)));
  return { access_token: access, token_type: "Bearer", expires_in: Math.floor(ACCESS_TTL_MS / 1000), refresh_token: refresh, scope: grant.scope };
}

export async function revokeGrant(db: Db, grantId: string, now = new Date(), reason = "revoke"): Promise<boolean> {
  const r = await db.update(S.mcpGrants).set({ revokedAt: now }).where(and(eq(S.mcpGrants.id, grantId), isNull(S.mcpGrants.revokedAt))).returning({ id: S.mcpGrants.id, clientName: S.mcpGrants.clientName });
  await db.update(S.mcpTokens).set({ revokedAt: now }).where(and(eq(S.mcpTokens.grantId, grantId), isNull(S.mcpTokens.revokedAt)));
  if (r.length) await audit(db, { event: reason, status: "ok", grantId, clientName: r[0].clientName }, now);
  return r.length > 0;
}

function pkceOk(verifier: string, challenge: string): boolean {
  if (!VERIFIER_RE.test(verifier)) return false;
  return b64url(createHash("sha256").update(verifier).digest()) === challenge;
}

export type TokenParams = Partial<Record<"grant_type" | "code" | "code_verifier" | "client_id" | "redirect_uri" | "refresh_token" | "resource" | "scope", string>>;

export async function exchangeToken(db: Db, p: TokenParams, origin: string, now = new Date()): Promise<TokenResponse> {
  if (!(await connectorEnabled(db))) throw new OAuthError("access_denied", "The Claude connector is turned off in GTMx Settings", 400);
  if (p.resource && canonicalResource(p.resource) !== canonicalResource(resourceUrl(origin))) throw new OAuthError("invalid_target", "Unknown resource");
  if (p.grant_type === "authorization_code") return exchangeCode(db, p, now);
  if (p.grant_type === "refresh_token") return refresh(db, p, now);
  throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token");
}

async function exchangeCode(db: Db, p: TokenParams, now: Date): Promise<TokenResponse> {
  if (!p.code || !p.code_verifier || !p.client_id || !p.redirect_uri) throw new OAuthError("invalid_request", "code, code_verifier, client_id and redirect_uri are required");
  const hash = sha256(p.code);
  const [used] = await db
    .update(S.mcpAuthCodes)
    .set({ usedAt: now })
    .where(and(eq(S.mcpAuthCodes.codeHash, hash), isNull(S.mcpAuthCodes.usedAt), gt(S.mcpAuthCodes.expiresAt, now)))
    .returning();
  if (!used) {
    // A replayed code: revoke whatever it produced (OAuth 2.1 section 4.1.3).
    const [old] = await db.select().from(S.mcpAuthCodes).where(eq(S.mcpAuthCodes.codeHash, hash));
    if (old?.usedAt) await revokeGrant(db, old.grantId, now, "code_reuse");
    throw new OAuthError("invalid_grant", "The authorization code is invalid, expired or already used");
  }
  if (used.clientId !== p.client_id) throw new OAuthError("invalid_grant", "The code was issued to another client");
  if (used.redirectUri !== p.redirect_uri) throw new OAuthError("invalid_grant", "redirect_uri does not match the authorization request");
  if (!pkceOk(p.code_verifier, used.codeChallenge)) throw new OAuthError("invalid_grant", "PKCE verification failed");
  const [grant] = await db.select().from(S.mcpGrants).where(eq(S.mcpGrants.id, used.grantId));
  if (!grant || grant.revokedAt) throw new OAuthError("invalid_grant", "This connection was revoked");
  const out = await issuePair(db, grant, now);
  await audit(db, { event: "token", status: "ok", grantId: grant.id, clientName: grant.clientName }, now);
  return out;
}

async function refresh(db: Db, p: TokenParams, now: Date): Promise<TokenResponse> {
  if (!p.refresh_token || !p.client_id) throw new OAuthError("invalid_request", "refresh_token and client_id are required");
  if (!p.refresh_token.startsWith(REFRESH_PREFIX)) throw new OAuthError("invalid_grant", "Unknown refresh token");
  const [row] = await db.select().from(S.mcpTokens).where(and(eq(S.mcpTokens.tokenHash, sha256(p.refresh_token)), eq(S.mcpTokens.kind, "refresh")));
  if (!row || row.revokedAt || row.expiresAt <= now) throw new OAuthError("invalid_grant", "The refresh token is invalid or expired");
  const [grant] = await db.select().from(S.mcpGrants).where(eq(S.mcpGrants.id, row.grantId));
  if (!grant || grant.revokedAt) throw new OAuthError("invalid_grant", "This connection was revoked");
  if (grant.clientId !== p.client_id) throw new OAuthError("invalid_grant", "The token was issued to another client");
  const rotated = async () => {
    const usedAt = row.usedAt ?? now;
    if (now.getTime() - usedAt.getTime() > REFRESH_REUSE_GRACE_MS) await revokeGrant(db, grant.id, now, "refresh_reuse");
    throw new OAuthError("invalid_grant", "The refresh token was already used");
  };
  if (row.usedAt) return rotated();
  const [won] = await db.update(S.mcpTokens).set({ usedAt: now }).where(and(eq(S.mcpTokens.id, row.id), isNull(S.mcpTokens.usedAt))).returning({ id: S.mcpTokens.id });
  if (!won) return rotated();
  if (p.scope) {
    const have = new Set(grant.scope.split(" "));
    const unknown = unknownScopes(p.scope);
    if (unknown.length || parseScopes(p.scope).some((s) => !have.has(s))) throw new OAuthError("invalid_scope", "A refresh cannot add permissions");
  }
  const out = await issuePair(db, grant, now);
  await audit(db, { event: "refresh", status: "ok", grantId: grant.id, clientName: grant.clientName }, now);
  return out;
}

/** RFC 7009. Revoking a refresh token ends the connection; revoking an access token ends that token. Always succeeds. */
export async function revokeToken(db: Db, token: string | undefined, now = new Date()): Promise<void> {
  if (!token || token.length > 200) return;
  const [row] = await db.select().from(S.mcpTokens).where(eq(S.mcpTokens.tokenHash, sha256(token)));
  if (!row) return;
  if (row.kind === "refresh") await revokeGrant(db, row.grantId, now);
  else await db.update(S.mcpTokens).set({ revokedAt: now }).where(eq(S.mcpTokens.id, row.id));
}

export type Principal = { grantId: string; clientId: string; clientName: string; scopes: Scope[]; expiresAt: Date };

/** A valid access token for this resource, or null (unknown, expired, revoked, other audience). */
export async function verifyAccessToken(db: Db, token: string | null, origin: string, now = new Date()): Promise<Principal | null> {
  if (!token || !token.startsWith(ACCESS_PREFIX) || token.length > 200) return null;
  const [row] = await db
    .select({ t: S.mcpTokens, g: S.mcpGrants })
    .from(S.mcpTokens)
    .innerJoin(S.mcpGrants, eq(S.mcpGrants.id, S.mcpTokens.grantId))
    .where(and(eq(S.mcpTokens.tokenHash, sha256(token)), eq(S.mcpTokens.kind, "access")));
  if (!row || row.t.revokedAt || row.t.expiresAt <= now || row.g.revokedAt) return null;
  if (canonicalResource(row.g.resource) !== canonicalResource(resourceUrl(origin))) return null;
  if (!row.g.lastUsedAt || now.getTime() - row.g.lastUsedAt.getTime() > 60_000) {
    await db.update(S.mcpGrants).set({ lastUsedAt: now }).where(eq(S.mcpGrants.id, row.g.id));
  }
  return { grantId: row.g.id, clientId: row.g.clientId, clientName: row.g.clientName, scopes: parseScopes(row.g.scope), expiresAt: row.t.expiresAt };
}

// ---------------------------------------------------------------- Settings

export type ConnectedClient = { id: string; name: string; redirectHost: string; scopes: string[]; createdAt: string; lastUsedAt: string | null };

export async function listConnections(db: Db): Promise<ConnectedClient[]> {
  const rows = await db.select().from(S.mcpGrants).where(and(isNull(S.mcpGrants.revokedAt), sql`exists (select 1 from ${S.mcpTokens} t where t.grant_id = ${S.mcpGrants.id})`)).orderBy(desc(sql`coalesce(${S.mcpGrants.lastUsedAt}, ${S.mcpGrants.createdAt})`)).limit(50);
  return rows.map((g) => ({ id: g.id, name: g.clientName, redirectHost: g.redirectHost, scopes: g.scope.split(" "), createdAt: g.createdAt.toISOString(), lastUsedAt: g.lastUsedAt?.toISOString() ?? null }));
}

export async function revokeAllConnections(db: Db, now = new Date()): Promise<void> {
  const rows = await db.select({ id: S.mcpGrants.id }).from(S.mcpGrants).where(isNull(S.mcpGrants.revokedAt));
  for (const r of rows) await revokeGrant(db, r.id, now);
}
