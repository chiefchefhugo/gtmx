import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { resetKeyCache } from "../security/crypto";
import { exportAll, deleteAll } from "../security/data";
import { authEnabled } from "./config";
import { csrfOk } from "./csrf";
import { isPublicPath, safeNext } from "./routes";
import { checkPassphrase, isSetUp, setPassphrase } from "./owner";
import { getProfile, saveProfile } from "./profile";
import { countSessions, createSession, hashId, revokeAllSessions, revokeSession, signSession, validateSession, verifySessionCookie } from "./session";
import { newState, openState, sealState } from "./oauth-state";
import { publicTokenLimit } from "./public-limit";
import { resetRateLimit } from "../security/rate-limit";

process.env.GTMX_ENCRYPTION_KEY = "22".repeat(32);
resetKeyCache();

let db: Db;
beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
});
afterAll(async () => {
  await db.$close?.();
});

const DAY = 86_400_000;

describe("session cookie", () => {
  const id = "a".repeat(43);
  it("verifies a signed cookie and rejects tampering and expiry", () => {
    const now = Date.UTC(2026, 11, 18);
    const c = signSession(id, now + DAY);
    expect(verifySessionCookie(c, now)?.id).toBe(id);
    expect(verifySessionCookie(c, now + DAY + 1)).toBeNull();
    const [i, exp, sig] = c.split(".");
    expect(verifySessionCookie(`${i}.${Number(exp) + 999}.${sig}`, now)).toBeNull();
    expect(verifySessionCookie(`${"b".repeat(43)}.${exp}.${sig}`, now)).toBeNull();
    expect(verifySessionCookie("nonsense", now)).toBeNull();
    expect(verifySessionCookie(undefined, now)).toBeNull();
  });
});

describe("server-side sessions", () => {
  it("creates, validates, slides and revokes", async () => {
    const t0 = new Date("2026-12-18T09:00:00Z");
    const s = await createSession(db, { method: "passphrase", userAgent: "test" }, t0);
    expect(s.expiresAt.getTime()).toBe(t0.getTime() + 30 * DAY);

    const v1 = await validateSession(db, s.cookie, new Date(t0.getTime() + 10 * 60_000));
    expect(v1?.refreshedCookie).toBeUndefined();

    const later = new Date(t0.getTime() + 5 * DAY);
    const v2 = await validateSession(db, s.cookie, later);
    expect(v2?.refreshedCookie).toBeDefined();
    expect(v2!.expiresAt.getTime()).toBe(later.getTime() + 30 * DAY);
    // The refreshed cookie keeps working past the original expiry.
    const v3 = await validateSession(db, v2!.refreshedCookie, new Date(t0.getTime() + 32 * DAY));
    expect(v3).not.toBeNull();

    await revokeSession(db, v2!.refreshedCookie);
    expect(await validateSession(db, s.cookie, later)).toBeNull();
  });

  it("expires sessions after 30 idle days", async () => {
    const t0 = new Date("2026-12-18T09:00:00Z");
    const s = await createSession(db, { method: "passphrase" }, t0);
    expect(await validateSession(db, s.cookie, new Date(t0.getTime() + 31 * DAY))).toBeNull();
  });

  it("sign out everywhere kills every session, or all but the current one", async () => {
    const now = new Date();
    const a = await createSession(db, { method: "passphrase" }, now);
    const b = await createSession(db, { method: "passphrase" }, now);
    const keep = hashId(verifySessionCookie(a.cookie)!.id);
    await revokeAllSessions(db, keep);
    expect(await validateSession(db, a.cookie)).not.toBeNull();
    expect(await validateSession(db, b.cookie)).toBeNull();
    await revokeAllSessions(db);
    expect(await countSessions(db)).toBe(0);
  });
});

describe("owner passphrase", () => {
  it("starts unset, then verifies", async () => {
    expect(await isSetUp(db)).toBe(false);
    expect(await checkPassphrase(db, "anything at all")).toBe(false);
    await setPassphrase(db, "a quiet harbour in Turku");
    expect(await isSetUp(db)).toBe(true);
    expect(await checkPassphrase(db, "a quiet harbour in Turku")).toBe(true);
    expect(await checkPassphrase(db, "a quiet harbour in Oulu")).toBe(false);
  });
});

describe("CSRF origin check", () => {
  const req = (method: string, h: Record<string, string>) => ({ method, url: "http://localhost:3000/api/tasks", headers: new Headers(h) });
  it("allows safe methods and same-origin writes", () => {
    expect(csrfOk(req("GET", { origin: "https://evil.example" }))).toBe(true);
    expect(csrfOk(req("POST", { origin: "http://localhost:3000" }))).toBe(true);
    expect(csrfOk(req("POST", { "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(csrfOk(req("POST", {}))).toBe(true); // non-browser client, no ambient cookies
  });
  it("blocks cross-site writes", () => {
    expect(csrfOk(req("POST", { origin: "https://evil.example" }))).toBe(false);
    expect(csrfOk(req("DELETE", { origin: "null" }))).toBe(false);
    expect(csrfOk(req("PATCH", { "sec-fetch-site": "cross-site" }))).toBe(false);
  });
  it("honours the configured public origin behind a reverse proxy", () => {
    const r = req("POST", { origin: "https://gtmx.example" });
    expect(csrfOk(r, {} as NodeJS.ProcessEnv)).toBe(false);
    expect(csrfOk(r, { GTMX_PUBLIC_ORIGIN: "https://gtmx.example" } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(csrfOk(req("POST", { origin: "https://gtmx.example", host: "gtmx.example", "x-forwarded-proto": "https" }), {} as NodeJS.ProcessEnv)).toBe(true);
  });
});

describe("route matcher", () => {
  it.each([
    "/api/health",
    "/signin",
    "/api/auth/signin",
    "/api/auth/setup",
    "/api/m365/callback",
    "/r/abc123token",
    "/api/requests/abc123token",
    "/manifest.webmanifest",
    "/icon.svg",
    "/icon-maskable.svg",
    "/_next/static/chunks/main.js",
  ])("%s is public", (p) => expect(isPublicPath(p)).toBe(true));

  it.each([
    "/",
    "/accounts",
    "/accounts/5f0c",
    "/settings",
    "/api/accounts",
    "/api/settings/export",
    "/api/m365/connect",
    "/api/auth/passphrase",
    "/api/auth/signout-all",
    "/api/team/requests",
    "/r/abc/extra",
    "/api/requests/abc/extra",
    "/api/health/x",
    "/accounts/x.svg",
  ])("%s is private", (p) => expect(isPublicPath(p)).toBe(false));

  it("only allows relative next paths", () => {
    expect(safeNext("/accounts?q=1")).toBe("/accounts?q=1");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext("/\\evil.example")).toBe("/");
    expect(safeNext(null)).toBe("/");
  });
});

describe("gate config", () => {
  it("is on in production unless GTMX_AUTH=off", () => {
    expect(authEnabled({ NODE_ENV: "production" } as NodeJS.ProcessEnv)).toBe(true);
    expect(authEnabled({ NODE_ENV: "production", GTMX_AUTH: "off" } as NodeJS.ProcessEnv)).toBe(false);
    expect(authEnabled({ NODE_ENV: "development" } as NodeJS.ProcessEnv)).toBe(false);
    expect(authEnabled({ NODE_ENV: "test", GTMX_AUTH: "on" } as NodeJS.ProcessEnv)).toBe(true);
  });
  it("rate limits the public request-link endpoint", () => {
    resetRateLimit();
    const r = { method: "POST", headers: new Headers({ "x-forwarded-for": "203.0.113.9" }) };
    const t = 5_000_000;
    for (let i = 0; i < 10; i++) expect(publicTokenLimit(r, "/api/requests/tok", t)!.ok).toBe(true);
    expect(publicTokenLimit(r, "/api/requests/tok", t)!.ok).toBe(false);
    expect(publicTokenLimit(r, "/accounts", t)).toBeNull();
  });
});

describe("OAuth state cookie", () => {
  it("seals and opens, and expires", () => {
    const st = newState("connect", "verifier", "http://localhost:3000/api/m365/callback", 1000);
    const sealed = sealState(st);
    expect(sealed).not.toContain("verifier");
    expect(openState(sealed, 2000)?.state).toBe(st.state);
    expect(openState(sealed, 1000 + 11 * 60_000)).toBeNull();
    expect(openState(sealed.slice(0, -2) + "xx", 2000)).toBeNull();
  });
});

describe("profile and GDPR tools", () => {
  it("saves a profile and validates the time zone", async () => {
    expect((await getProfile(db)).defaultLanguage).toBe("en");
    await saveProfile(db, { name: "Test Owner", emailSignature: "Best,\nTest", defaultLanguage: "fi", timeZone: "Europe/Helsinki" });
    expect(await getProfile(db)).toMatchObject({ defaultLanguage: "fi", timeZone: "Europe/Helsinki" });
    await expect(saveProfile(db, { name: "", emailSignature: "", defaultLanguage: "en", timeZone: "Mars/Olympus" })).rejects.toThrow();
  });

  it("exports everything except secrets, then deletes it all but keeps the lock", async () => {
    await db.insert(S.accounts).values({ name: "Example Oy", nameKey: "example" });
    await db.insert(S.oauthTokens).values({ provider: "microsoft", accessTokenEnc: "v1.x.y.z", expiresAt: new Date() });
    const s = await createSession(db, { method: "passphrase" });
    const other = await createSession(db, { method: "passphrase" });

    const dump = await exportAll(db);
    expect(dump.tables.accounts).toHaveLength(1);
    expect(dump.tables.app_settings).toHaveLength(1);
    expect(dump.tables).not.toHaveProperty("oauth_tokens");
    expect(dump.tables).not.toHaveProperty("auth_owner");
    expect(dump.tables).not.toHaveProperty("auth_sessions");
    expect(JSON.stringify(dump)).not.toContain("scrypt$");

    const keep = hashId(verifySessionCookie(s.cookie)!.id);
    await deleteAll(db, keep);
    expect(await db.select().from(S.accounts)).toHaveLength(0);
    expect(await db.select().from(S.oauthTokens)).toHaveLength(0);
    expect(await db.select().from(S.appSettings)).toHaveLength(0);
    expect(await validateSession(db, s.cookie)).not.toBeNull();
    expect(await validateSession(db, other.cookie)).toBeNull();
    expect(await isSetUp(db)).toBe(true);
  });
});
