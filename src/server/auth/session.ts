/**
 * Sessions: signed cookie + server-side row.
 *
 * Cookie value: `<id>.<expSeconds>.<hmac>`; the HMAC (key derived from the master key) rejects forged or
 * edited cookies before any database work. The row (keyed by SHA-256 of the id) is the source of truth:
 * deleting it signs that device out, deleting all rows is "sign out everywhere".
 * 30-day sliding expiry, refreshed at most hourly.
 */
import { createHash } from "node:crypto";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import type { Db } from "../db/create";
import { authSessions } from "../db/schema";
import { deriveKey, hmac, randomToken, safeEqual } from "../security/crypto";
import { SESSION_MS, SESSION_TOUCH_MS } from "./config";

export const COOKIE_SECURE = "__Host-gtmx_session";
export const COOKIE_PLAIN = "gtmx_session";

const sessionKey = () => deriveKey("session");
export const hashId = (id: string) => createHash("sha256").update(id).digest("hex");

export function signSession(id: string, expMs: number, key: Buffer = sessionKey()): string {
  const exp = Math.floor(expMs / 1000);
  return `${id}.${exp}.${hmac(key, `${id}.${exp}`)}`;
}

/** Signature and expiry only (no database). */
export function verifySessionCookie(
  value: string | undefined | null,
  now = Date.now(),
  key: Buffer = sessionKey(),
): { id: string; expMs: number } | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [id, exp, sig] = parts;
  if (!/^[\w-]{20,100}$/.test(id) || !/^\d{1,12}$/.test(exp)) return null;
  if (!safeEqual(sig, hmac(key, `${id}.${exp}`))) return null;
  const expMs = Number(exp) * 1000;
  if (expMs <= now) return null;
  return { id, expMs };
}

export type SessionInfo = { sessionId: string; method: string; refreshedCookie?: string; expiresAt: Date };

export async function createSession(
  db: Db,
  opts: { method: "passphrase" | "microsoft" | "setup"; userAgent?: string | null },
  now = new Date(),
): Promise<{ cookie: string; expiresAt: Date }> {
  const id = randomToken(32);
  const expiresAt = new Date(now.getTime() + SESSION_MS);
  await db.insert(authSessions).values({
    id: hashId(id),
    method: opts.method,
    userAgent: opts.userAgent?.slice(0, 300) ?? null,
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
  });
  // Opportunistic clean-up of expired rows.
  await db.delete(authSessions).where(lt(authSessions.expiresAt, now));
  return { cookie: signSession(id, expiresAt.getTime()), expiresAt };
}

/** Full check: signature, expiry and a live server-side row. Slides the expiry when due. */
export async function validateSession(db: Db, cookie: string | undefined | null, now = new Date()): Promise<SessionInfo | null> {
  const v = verifySessionCookie(cookie, now.getTime());
  if (!v) return null;
  const key = hashId(v.id);
  const [row] = await db
    .select()
    .from(authSessions)
    .where(and(eq(authSessions.id, key), gt(authSessions.expiresAt, now)));
  if (!row) return null;
  if (now.getTime() - row.lastSeenAt.getTime() < SESSION_TOUCH_MS) {
    return { sessionId: row.id, method: row.method, expiresAt: row.expiresAt };
  }
  const expiresAt = new Date(now.getTime() + SESSION_MS);
  await db.update(authSessions).set({ lastSeenAt: now, expiresAt }).where(eq(authSessions.id, key));
  return { sessionId: row.id, method: row.method, expiresAt, refreshedCookie: signSession(v.id, expiresAt.getTime()) };
}

export async function revokeSession(db: Db, cookie: string | undefined | null): Promise<void> {
  const v = verifySessionCookie(cookie);
  if (v) await db.delete(authSessions).where(eq(authSessions.id, hashId(v.id)));
}

/** Sign out everywhere (optionally keeping the current session, by its stored id). */
export async function revokeAllSessions(db: Db, keepSessionId?: string): Promise<void> {
  if (keepSessionId) await db.delete(authSessions).where(ne(authSessions.id, keepSessionId));
  else await db.delete(authSessions);
}

export async function countSessions(db: Db, now = new Date()): Promise<number> {
  const rows = await db.select({ id: authSessions.id }).from(authSessions).where(gt(authSessions.expiresAt, now));
  return rows.length;
}

// ---------- cookie plumbing ----------
type CookieReader = { get(name: string): { value: string } | undefined };

export function readSessionCookie(cookies: CookieReader): string | undefined {
  return cookies.get(COOKIE_SECURE)?.value ?? cookies.get(COOKIE_PLAIN)?.value;
}

/** Secure everywhere except plain-http loopback (http://localhost), where browsers may drop Secure cookies. */
export function isSecureRequest(req: { url: string; headers: Headers }): boolean {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? new URL(req.url).protocol.replace(":", "");
  if (proto === "https") return true;
  const host = new URL(req.url).hostname;
  return !(host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost"));
}

export function sessionCookie(req: { url: string; headers: Headers }, value: string, expiresAt: Date) {
  const secure = isSecureRequest(req);
  return {
    name: secure ? COOKIE_SECURE : COOKIE_PLAIN,
    value,
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

type CookieWriter = { set(c: ReturnType<typeof sessionCookie>): unknown; delete(name: string): unknown };

export function setSessionCookie(cookies: CookieWriter, req: { url: string; headers: Headers }, value: string, expiresAt: Date) {
  cookies.set(sessionCookie(req, value, expiresAt));
}

export function clearSessionCookies(cookies: { set(c: { name: string; value: string; path: string; maxAge: number; secure?: boolean; httpOnly?: boolean }): unknown }) {
  cookies.set({ name: COOKIE_PLAIN, value: "", path: "/", maxAge: 0, httpOnly: true });
  cookies.set({ name: COOKIE_SECURE, value: "", path: "/", maxAge: 0, httpOnly: true, secure: true });
}
