/**
 * Outlook add-in pairing and tokens.
 *
 * The pane runs inside Outlook's webview, where the GTMx session cookie is blocked (third-party context).
 * So: the owner generates a short-lived one-time code in Settings, the pane exchanges it once for a
 * long-lived read-only bearer token kept in the pane's localStorage. Only SHA-256 hashes are stored.
 */
import { createHash } from "node:crypto";
import { and, desc, eq, gt, isNull, lt } from "drizzle-orm";
import type { Db } from "../db/create";
import { addinPairings, addinTokens } from "../db/schema";
import { randomToken } from "../security/crypto";

export const ADDIN_SCOPE = "addin:read";
export const PAIRING_TTL_MS = 10 * 60_000;
export const TOKEN_TTL_MS = 180 * 86_400_000;
const TOKEN_PREFIX = "gtmxa_";
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** "ABCD-EFGH-JKMN": 12 chars, about 60 bits; one use, 10 minutes, rate limited. */
export function newPairingCode(): string {
  const bytes = Buffer.from(randomToken(24), "base64url");
  let out = "";
  for (let i = 0; i < 12; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8)}`;
}

export const normaliseCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

export async function createPairingCode(db: Db, now = new Date()): Promise<{ code: string; expiresAt: Date }> {
  const code = newPairingCode();
  const expiresAt = new Date(now.getTime() + PAIRING_TTL_MS);
  await db.insert(addinPairings).values({ codeHash: sha256(normaliseCode(code)), expiresAt, createdAt: now });
  await db.delete(addinPairings).where(lt(addinPairings.expiresAt, new Date(now.getTime() - 86_400_000)));
  return { code, expiresAt };
}

/** Trades a valid unused code for a token. Returns null for unknown, used or expired codes (indistinguishable). */
export async function redeemPairingCode(db: Db, code: string, label: string, now = new Date()): Promise<{ token: string; expiresAt: Date; id: string } | null> {
  const hash = sha256(normaliseCode(code));
  // Atomic single use: only one concurrent redeemer gets the row back.
  const [used] = await db
    .update(addinPairings)
    .set({ usedAt: now })
    .where(and(eq(addinPairings.codeHash, hash), isNull(addinPairings.usedAt), gt(addinPairings.expiresAt, now)))
    .returning({ id: addinPairings.id });
  if (!used) return null;
  const token = TOKEN_PREFIX + randomToken(32);
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS);
  const [row] = await db
    .insert(addinTokens)
    .values({ tokenHash: sha256(token), scope: ADDIN_SCOPE, label: label.trim().slice(0, 80) || "Outlook", createdAt: now, expiresAt })
    .returning({ id: addinTokens.id });
  return { token, expiresAt, id: row.id };
}

export type TokenCheck = { id: string; scope: string } | null;

/** Valid = known, not revoked, not expired, and carrying the required scope. */
export async function verifyAddinToken(db: Db, token: string | null | undefined, scope = ADDIN_SCOPE, now = new Date()): Promise<TokenCheck> {
  if (!token || !token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
  const [row] = await db
    .select()
    .from(addinTokens)
    .where(and(eq(addinTokens.tokenHash, sha256(token)), isNull(addinTokens.revokedAt), gt(addinTokens.expiresAt, now)));
  if (!row || row.scope !== scope) return null;
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() > 5 * 60_000) {
    await db.update(addinTokens).set({ lastUsedAt: now }).where(eq(addinTokens.id, row.id));
  }
  return { id: row.id, scope: row.scope };
}

export async function listAddinDevices(db: Db, now = new Date()) {
  const rows = await db.select().from(addinTokens).where(isNull(addinTokens.revokedAt)).orderBy(desc(addinTokens.createdAt));
  return rows
    .filter((r) => r.expiresAt > now)
    .map((r) => ({ id: r.id, label: r.label, createdAt: r.createdAt.toISOString(), lastUsedAt: r.lastUsedAt?.toISOString() ?? null, expiresAt: r.expiresAt.toISOString() }));
}

export async function revokeAddinToken(db: Db, id: string, now = new Date()): Promise<boolean> {
  const r = await db.update(addinTokens).set({ revokedAt: now }).where(and(eq(addinTokens.id, id), isNull(addinTokens.revokedAt))).returning({ id: addinTokens.id });
  return r.length > 0;
}

export async function revokeAllAddinTokens(db: Db, now = new Date()): Promise<void> {
  await db.update(addinTokens).set({ revokedAt: now }).where(isNull(addinTokens.revokedAt));
}
