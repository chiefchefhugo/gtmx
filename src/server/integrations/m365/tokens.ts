/** Encrypted Microsoft token storage and refresh. Tokens never leave the server. */
import { eq } from "drizzle-orm";
import type { Db } from "../../db/create";
import { oauthTokens } from "../../db/schema";
import { decrypt, encrypt } from "../../security/crypto";
import { OAuthError, oauthConfig, refreshTokens, type TokenSet } from "./oauth";

const PROVIDER = "microsoft";
const SKEW_MS = 5 * 60_000;

export class NotConnectedError extends Error {
  constructor(message = "Microsoft 365 is not connected. Connect it in Settings.") {
    super(message);
    this.name = "NotConnectedError";
  }
}

export async function saveTokens(db: Db, t: TokenSet, account?: { id: string; email: string; name: string }): Promise<void> {
  const aad = PROVIDER;
  const values = {
    accessTokenEnc: encrypt(t.accessToken, undefined, aad),
    refreshTokenEnc: t.refreshToken ? encrypt(t.refreshToken, undefined, aad) : null,
    expiresAt: t.expiresAt,
    scopes: t.scopes,
    ...(account ? { accountId: account.id, accountEmail: account.email, accountName: account.name } : {}),
  };
  await db
    .insert(oauthTokens)
    .values({ provider: PROVIDER, ...values })
    .onConflictDoUpdate({
      target: oauthTokens.provider,
      // Microsoft may not return a new refresh token on every refresh; keep the old one then.
      set: t.refreshToken ? values : { ...values, refreshTokenEnc: undefined },
    });
}

export async function connection(db: Db) {
  const [row] = await db.select().from(oauthTokens).where(eq(oauthTokens.provider, PROVIDER));
  if (!row) return null;
  return { accountEmail: row.accountEmail, accountName: row.accountName, accountId: row.accountId, scopes: row.scopes, connectedAt: row.createdAt, updatedAt: row.updatedAt };
}

export async function deleteTokens(db: Db): Promise<void> {
  await db.delete(oauthTokens).where(eq(oauthTokens.provider, PROVIDER));
}

const g = globalThis as unknown as { __gtmxRefresh?: Promise<string> | null };

/** A valid access token, refreshing (single-flight) when it expires within five minutes. */
export async function getAccessToken(db: Db, opts: { force?: boolean; fetch?: typeof fetch; now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const [row] = await db.select().from(oauthTokens).where(eq(oauthTokens.provider, PROVIDER));
  if (!row) throw new NotConnectedError();
  if (!opts.force && row.expiresAt.getTime() - SKEW_MS > now.getTime()) return decrypt(row.accessTokenEnc, undefined, PROVIDER);
  if (!row.refreshTokenEnc) throw new NotConnectedError("Microsoft 365 session expired. Connect again in Settings.");
  const cfg = oauthConfig();
  if (!cfg) throw new NotConnectedError("Microsoft 365 app registration is not configured (GTMX_M365_CLIENT_ID / TENANT_ID).");

  g.__gtmxRefresh ??= (async () => {
    try {
      const t = await refreshTokens(cfg, decrypt(row.refreshTokenEnc!, undefined, PROVIDER), opts.fetch, now);
      await saveTokens(db, t);
      return t.accessToken;
    } catch (e) {
      // invalid_grant: refresh token revoked or expired (password change, admin revocation, 90 days idle).
      if (e instanceof OAuthError && e.code === "invalid_grant") {
        await deleteTokens(db);
        throw new NotConnectedError("Microsoft 365 access was revoked or expired. Connect again in Settings.");
      }
      throw e;
    } finally {
      g.__gtmxRefresh = null;
    }
  })();
  return g.__gtmxRefresh;
}
