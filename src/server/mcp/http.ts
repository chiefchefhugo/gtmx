/**
 * HTTP layer of the Claude connector: the MCP endpoint, discovery documents and OAuth endpoints, as
 * web-standard (Request) => Response functions with the database injected (thin Next.js routes call them;
 * tests call them directly). No cookies are read here: /api/mcp accepts only Bearer access tokens.
 */
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Db } from "../db/create";
import { clientKey, rateLimit } from "../security/rate-limit";
import {
  ALL_SCOPES,
  AUTHORIZE_PATH,
  DEFAULT_SCOPES,
  TOOL_SCOPES,
  cimdOrigins,
  protectedResourceMetadataUrl,
  publicOrigin,
  resourceUrl,
  type Scope,
} from "./config";
import {
  OAuthError,
  approve,
  audit,
  connectorEnabled,
  deny,
  exchangeToken,
  registerClient,
  revokeToken,
  validateAuthorize,
  verifyAccessToken,
  type AuthorizeParams,
  type FetchLike,
  type TokenParams,
} from "./oauth";
import { buildMcpServer } from "./server";

export type HttpDeps = { db: Db; now?: Date; fetch?: FetchLike };

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };
/** Discovery and registration are public, credential-free documents: any origin may read them (browser-based MCP clients). */
const OPEN_CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version, Mcp-Method", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };

const jsonRes = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...NO_STORE, ...headers } });

const oauthError = (e: OAuthError) => jsonRes({ error: e.error, error_description: e.description }, e.status, OPEN_CORS);

export const preflight = () => new Response(null, { status: 204, headers: { ...OPEN_CORS, "Access-Control-Max-Age": "600" } });

export const bearerToken = (req: Request) => /^Bearer\s+([\w.~+/-]{10,300}=*)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;

// ---------------------------------------------------------------- discovery

/** RFC 9728 protected resource metadata for /api/mcp. */
export function protectedResourceMetadata(req: Request): Response {
  const origin = publicOrigin(req);
  return jsonRes(
    {
      resource: resourceUrl(origin),
      authorization_servers: [origin],
      scopes_supported: DEFAULT_SCOPES,
      bearer_methods_supported: ["header"],
      resource_name: "GTMx",
    },
    200,
    OPEN_CORS,
  );
}

/** RFC 8414 authorization server metadata. */
export function authorizationServerMetadata(req: Request): Response {
  const origin = publicOrigin(req);
  return jsonRes(
    {
      issuer: origin,
      authorization_endpoint: `${origin}${AUTHORIZE_PATH}`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      revocation_endpoint: `${origin}/api/oauth/revoke`,
      scopes_supported: [...ALL_SCOPES, "offline_access"],
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      client_id_metadata_document_supported: cimdOrigins().length > 0,
      authorization_response_iss_parameter_supported: true,
    },
    200,
    OPEN_CORS,
  );
}

// ---------------------------------------------------------------- OAuth endpoints

async function formOrJson(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") ?? "";
  const text = await req.text();
  if (text.length > 16_384) throw new OAuthError("invalid_request", "Request too large");
  if (type.includes("application/json")) {
    try {
      const o = JSON.parse(text) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    } catch {
      throw new OAuthError("invalid_request", "Body must be valid JSON");
    }
  }
  return Object.fromEntries(new URLSearchParams(text));
}

export async function handleRegister(req: Request, d: HttpDeps): Promise<Response> {
  const r = rateLimit(`mcp-register:${clientKey(req)}`, 20, 60 * 60_000);
  if (!r.ok) return jsonRes({ error: "slow_down", error_description: "Too many registrations" }, 429, { ...OPEN_CORS, "Retry-After": String(r.retryAfterSec) });
  if (!(await connectorEnabled(d.db))) return jsonRes({ error: "access_denied", error_description: "The Claude connector is turned off in GTMx Settings" }, 403, OPEN_CORS);
  let body: unknown;
  try {
    const text = await req.text();
    if (text.length > 16_384) throw new OAuthError("invalid_client_metadata", "Request too large");
    body = JSON.parse(text);
  } catch (e) {
    return oauthError(e instanceof OAuthError ? e : new OAuthError("invalid_client_metadata", "Body must be valid JSON"));
  }
  try {
    return jsonRes(await registerClient(d.db, body, d.now), 201, OPEN_CORS);
  } catch (e) {
    if (e instanceof OAuthError) {
      await audit(d.db, { event: "register", status: "denied", detail: e.error });
      return oauthError(e);
    }
    throw e;
  }
}

export async function handleToken(req: Request, d: HttpDeps): Promise<Response> {
  const r = rateLimit(`mcp-token:${clientKey(req)}`, 60, 60_000);
  if (!r.ok) return jsonRes({ error: "slow_down", error_description: "Too many token requests" }, 429, { ...OPEN_CORS, "Retry-After": String(r.retryAfterSec) });
  try {
    const p = (await formOrJson(req)) as TokenParams;
    return jsonRes(await exchangeToken(d.db, p, publicOrigin(req), d.now), 200, OPEN_CORS);
  } catch (e) {
    if (e instanceof OAuthError) {
      await audit(d.db, { event: "token", status: "denied", detail: e.error });
      return oauthError(e);
    }
    throw e;
  }
}

export async function handleRevoke(req: Request, d: HttpDeps): Promise<Response> {
  const r = rateLimit(`mcp-revoke:${clientKey(req)}`, 60, 60_000);
  if (!r.ok) return jsonRes({ error: "slow_down" }, 429, OPEN_CORS);
  try {
    const p = await formOrJson(req);
    await revokeToken(d.db, p.token, d.now);
  } catch (e) {
    if (e instanceof OAuthError) return oauthError(e);
    throw e;
  }
  return new Response(null, { status: 200, headers: { ...NO_STORE, ...OPEN_CORS } });
}

const AUTH_FIELDS = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "scope", "state", "resource"] as const;

export const authorizeParamsFrom = (get: (k: string) => string | null | undefined): AuthorizeParams =>
  Object.fromEntries(AUTH_FIELDS.map((k) => [k, get(k) ?? undefined]).filter(([, v]) => v !== undefined)) as AuthorizeParams;

/**
 * The consent form's POST (the owner is signed in; the route checks the session and the gate checks Origin).
 * Re-validates every parameter, then redirects to the client with a code or access_denied.
 */
export async function handleAuthorizeDecision(req: Request, d: HttpDeps): Promise<Response> {
  const form = await req.formData();
  const get = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : null;
  };
  const origin = publicOrigin(req);
  const page = (msg: string, status = 400) =>
    new Response(`<!doctype html><meta charset="utf-8"><title>GTMx</title><p>${msg.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)}</p>`, {
      status,
      headers: { "Content-Type": "text/html; charset=utf-8", ...NO_STORE },
    });
  if (!(await connectorEnabled(d.db))) return page("The Claude connector is turned off in GTMx Settings.", 403);
  const check = await validateAuthorize(d.db, authorizeParamsFrom(get), origin, { fetch: d.fetch, now: d.now });
  if (!check.ok) return check.redirect ? Response.redirect(check.redirect, 303) : page(check.description);
  const v = check.value;
  if (get("decision") !== "allow") return Response.redirect(await deny(d.db, v, origin, d.now), 303);
  const granted = form.getAll("grant").filter((x): x is string => typeof x === "string") as Scope[];
  try {
    return Response.redirect(await approve(d.db, v, granted, origin, d.now), 303);
  } catch (e) {
    if (e instanceof OAuthError) return page(e.description);
    throw e;
  }
}

// ---------------------------------------------------------------- the MCP endpoint

function challenge(origin: string, status: 401 | 403, opts: { error?: string; description?: string; scope?: string[] } = {}): Response {
  const parts = [
    opts.error ? `error="${opts.error}"` : null,
    opts.description ? `error_description="${opts.description}"` : null,
    `resource_metadata="${protectedResourceMetadataUrl(origin)}"`,
    `scope="${(opts.scope ?? DEFAULT_SCOPES).join(" ")}"`,
  ].filter(Boolean);
  return jsonRes({ error: opts.error ?? "invalid_token", error_description: opts.description ?? "Sign in to GTMx" }, status, { "WWW-Authenticate": `Bearer ${parts.join(", ")}` });
}

/** Tools called in a JSON-RPC body (single message or batch). */
export function toolsCalled(body: unknown): string[] {
  const msgs = Array.isArray(body) ? body : [body];
  return msgs
    .filter((m): m is { method: string; params?: { name?: unknown } } => !!m && typeof m === "object" && (m as { method?: unknown }).method === "tools/call")
    .map((m) => (typeof m.params?.name === "string" ? m.params.name : ""))
    .filter(Boolean);
}

export async function handleMcp(req: Request, d: HttpDeps): Promise<Response> {
  const origin = publicOrigin(req);
  const now = d.now ?? new Date();
  if (req.method === "OPTIONS") return preflight();
  const token = bearerToken(req);
  if (!token) {
    const r = rateLimit(`mcp-anon:${clientKey(req)}`, 120, 60_000);
    if (!r.ok) return jsonRes({ error: "slow_down" }, 429, { "Retry-After": String(r.retryAfterSec) });
    return challenge(origin, 401);
  }
  const principal = await verifyAccessToken(d.db, token, origin, now);
  if (!principal) return challenge(origin, 401, { error: "invalid_token", description: "The access token is invalid or expired" });
  if (!(await connectorEnabled(d.db))) {
    await audit(d.db, { event: "disabled", status: "denied", grantId: principal.grantId, clientName: principal.clientName }, now);
    return jsonRes({ error: "connector_disabled", error_description: "The Claude connector is turned off in GTMx Settings" }, 403);
  }
  const r = rateLimit(`mcp:${principal.grantId}`, 120, 60_000);
  if (!r.ok) return jsonRes({ error: "slow_down", error_description: "Too many requests" }, 429, { "Retry-After": String(r.retryAfterSec) });
  if (req.method !== "POST") return jsonRes({ error: "method_not_allowed", error_description: "This stateless MCP endpoint accepts POST only" }, 405, { Allow: "POST, OPTIONS" });

  const text = await req.text();
  if (text.length > 1_000_000) return jsonRes({ error: "too_large" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return jsonRes({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }, 400);
  }
  // Scope gate before the SDK: a missing scope must be an HTTP 403 so Claude can ask the owner for it.
  const missing = [...new Set(toolsCalled(body).map((t) => TOOL_SCOPES[t]).filter((s): s is Scope => !!s && !principal.scopes.includes(s)))];
  if (missing.length) {
    await audit(d.db, { event: "scope", status: "denied", grantId: principal.grantId, clientName: principal.clientName, detail: missing.join(" ") }, now);
    return challenge(origin, 403, { error: "insufficient_scope", description: "This needs another GTMx permission", scope: [...new Set([...principal.scopes, ...missing])] });
  }

  const handler = createMcpHandler(() => buildMcpServer({ db: d.db, origin, now: d.now, principal }), { legacy: "stateless", onerror: (e) => console.error("[mcp]", e.message) });
  const forwarded = new Request(req.url, { method: "POST", headers: req.headers, body: text });
  const res = await handler.fetch(forwarded, {
    parsedBody: body,
    authInfo: { token, clientId: principal.clientId, scopes: principal.scopes, expiresAt: Math.floor(principal.expiresAt.getTime() / 1000), resource: new URL(resourceUrl(origin)) },
  });
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", "no-store");
  return out;
}
