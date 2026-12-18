import "server-only";
import { getDb } from "../db/client";
import { HttpError } from "../http";
import { authEnabled } from "../auth/config";
import { allowedOrigins } from "../auth/csrf";
import { currentSession } from "../auth/request";
import { clientKey, rateLimit } from "../security/rate-limit";
import { verifyAddinToken } from "./tokens";

export const bearer = (req: Request) => /^Bearer ([\w.-]{10,200})$/.exec(req.headers.get("authorization") ?? "")?.[1] ?? null;

/**
 * /api/addin/* accepts only a valid add-in bearer token (scope addin:read) or the normal owner session.
 * With sign-in off (dev, tests) the owner is implied, as everywhere else. Rate limited per token/client.
 */
export async function requireAddinAccess(req: Request): Promise<void> {
  const token = bearer(req);
  const db = await getDb();
  const id = token ? await verifyAddinToken(db, token) : null;
  const key = id ? `addin:${id.id}` : `addin-anon:${clientKey(req)}`;
  const r = rateLimit(key, id ? 120 : 30, 60_000);
  if (!r.ok) throw new HttpError(429, "Too many requests. Try again shortly.");
  if (id) return;
  if (!authEnabled()) return;
  if (await currentSession()) return;
  throw new HttpError(401, "Pair this add-in in GTMx Settings");
}

/** CORS locked to GTMx's own origin(s). Never "*", never reflects an unknown origin. */
export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin");
  const h: Record<string, string> = { Vary: "Origin" };
  if (origin && allowedOrigins(req).includes(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    h["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    h["Access-Control-Max-Age"] = "600";
  }
  return h;
}

export function withCors(req: Request, res: Response): Response {
  for (const [k, v] of Object.entries(corsHeaders(req))) res.headers.set(k, v);
  return res;
}

export const pairLimit = (req: Request) => rateLimit(`addin-pair:${clientKey(req)}`, 8, 10 * 60_000);
