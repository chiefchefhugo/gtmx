import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../../db/create";
import * as S from "../../db/schema";
import { resetKeyCache } from "../../security/crypto";
import { createGraphM365, GRAPH, GraphError, retryAfterMs } from "./graph";
import { authorizeUrl, exchangeCode, pkcePair, SCOPES } from "./oauth";
import { connection, getAccessToken, NotConnectedError, saveTokens } from "./tokens";
import { syncMail } from "../../mail/ingest";

process.env.GTMX_ENCRYPTION_KEY = "33".repeat(32);
resetKeyCache();

type Call = { url: string; init: RequestInit };
type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };

/** Mock fetch: a list of [url matcher, reply] consumed in order. */
function mockFetch(script: [RegExp | string, Reply][]) {
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const i = script.findIndex(([m]) => (typeof m === "string" ? url === m : m.test(url)));
    if (i < 0) throw new Error(`Unexpected fetch ${url}`);
    const [, r] = script.splice(i, 1)[0];
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status ?? 200, headers: r.headers });
  }) as typeof fetch;
  return { f, calls, script };
}

const msg = (id: string, from = "anna@prospect.example", extra: Record<string, unknown> = {}) => ({
  id,
  internetMessageId: `<${id}@mail.example>`,
  conversationId: `conv-${id}`,
  from: { emailAddress: { name: "Anna Prospect", address: from } },
  toRecipients: [{ emailAddress: { name: "Test User", address: "test.user@gtmx.example" } }],
  ccRecipients: [],
  sentDateTime: "2026-12-10T08:00:00Z",
  subject: `Re: e-invoicing ${id}`,
  uniqueBody: { contentType: "text", content: `New text ${id}` },
  bodyPreview: `Preview ${id}`,
  ...extra,
});

const sleeps: number[] = [];
const deps = (f: typeof fetch) => ({
  fetch: f,
  getAccessToken: async () => "tok",
  sleep: async (ms: number) => void sleeps.push(ms),
  now: () => new Date("2026-12-18T00:00:00Z"),
});

describe("Graph mailDelta", () => {
  it("first sync: filters by date, follows nextLink pages and returns the deltaLink", async () => {
    const m = mockFetch([
      [/\/me\/mailFolders\/inbox\/messages\/delta\?/, { body: { value: [msg("1"), msg("2")], "@odata.nextLink": `${GRAPH}/next-page-2` } }],
      [`${GRAPH}/next-page-2`, { body: { value: [msg("3"), { id: "gone", "@removed": { reason: "deleted" } }, msg("d", undefined, { isDraft: true })], "@odata.deltaLink": `${GRAPH}/delta-token-1` } }],
    ]);
    const g = createGraphM365(deps(m.f));
    const r = await g.mailDelta("inbox", null);
    expect(r.messages.map((x) => x.id)).toEqual(["1", "2", "3"]);
    expect(r.deltaLink).toBe(`${GRAPH}/delta-token-1`);
    expect(r.messages[0]).toMatchObject({ uniqueBody: "New text 1", from: { address: "anna@prospect.example" }, internetMessageId: "<1@mail.example>" });
    const first = decodeURIComponent(m.calls[0].url);
    expect(first).toContain("receivedDateTime ge 2026-09-19");
    expect(first).toContain("uniqueBody");
    const h = m.calls[0].init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer tok");
    expect(h.Prefer).toContain('outlook.body-content-type="text"');
  });

  it("uses a stored deltaLink and restarts the sync window after 410 Gone", async () => {
    const m = mockFetch([
      [`${GRAPH}/old-delta`, { status: 410, body: { error: { code: "SyncStateNotFound", message: "expired" } } }],
      [/\/me\/mailFolders\/sentitems\/messages\/delta\?/, { body: { value: [msg("9")], "@odata.deltaLink": `${GRAPH}/fresh-delta` } }],
    ]);
    const r = await createGraphM365(deps(m.f)).mailDelta("sentitems", `${GRAPH}/old-delta`);
    expect(r.messages).toHaveLength(1);
    expect(r.deltaLink).toBe(`${GRAPH}/fresh-delta`);
  });

  it("treats a stub delta link as a fresh start", async () => {
    const m = mockFetch([[/messages\/delta\?/, { body: { value: [], "@odata.deltaLink": `${GRAPH}/d` } }]]);
    await createGraphM365(deps(m.f)).mailDelta("inbox", "stub:inbox:3");
    expect(m.calls).toHaveLength(1);
  });

  it("honours Retry-After on 429 and 503", async () => {
    sleeps.length = 0;
    const m = mockFetch([
      [`${GRAPH}/d1`, { status: 429, headers: { "Retry-After": "7" } }],
      [`${GRAPH}/d1`, { status: 503, headers: { "Retry-After": "2" } }],
      [`${GRAPH}/d1`, { body: { value: [], "@odata.deltaLink": `${GRAPH}/d2` } }],
    ]);
    const r = await createGraphM365(deps(m.f)).mailDelta("inbox", `${GRAPH}/d1`);
    expect(r.deltaLink).toBe(`${GRAPH}/d2`);
    expect(sleeps).toEqual([7000, 2000]);
  });

  it("gives up after max retries with a GraphError", async () => {
    const m = mockFetch(Array.from({ length: 3 }, () => [`${GRAPH}/d1`, { status: 429 }] as [string, Reply]));
    await expect(createGraphM365({ ...deps(m.f), maxRetries: 2 }).mailDelta("inbox", `${GRAPH}/d1`)).rejects.toBeInstanceOf(GraphError);
  });

  it("retries once with a forced token refresh after 401", async () => {
    const forced: boolean[] = [];
    const m = mockFetch([
      [/\/me\?/, { status: 401, body: { error: { code: "InvalidAuthenticationToken" } } }],
      [/\/me\?/, { body: { id: "u-1", displayName: "Test User", mail: "Test.User@gtmx.example", userPrincipalName: "test.user@gtmx.onmicrosoft.com" } }],
    ]);
    const g = createGraphM365({ ...deps(m.f), getAccessToken: async (o) => (forced.push(!!o?.force), "tok") });
    expect(await g.me()).toEqual({ email: "test.user@gtmx.example", name: "Test User", tenantDomains: ["gtmx.example", "gtmx.onmicrosoft.com"] });
    expect(forced).toEqual([false, true]);
  });

  it("refuses to follow links off graph.microsoft.com", async () => {
    const m = mockFetch([[/delta\?/, { body: { value: [], "@odata.nextLink": "https://evil.example/steal" } }]]);
    await expect(createGraphM365(deps(m.f)).mailDelta("inbox", null)).rejects.toThrow(/non-Graph/);
  });
});

describe("Graph getSchedule and directory", () => {
  it("asks for 30-minute intervals in UTC and maps busy blocks", async () => {
    const m = mockFetch([
      [
        `${GRAPH}/me/calendar/getSchedule`,
        {
          body: {
            value: [
              {
                scheduleId: "Eero@gtmx.example",
                scheduleItems: [
                  { status: "busy", start: { dateTime: "2026-12-21T09:00:00.0000000" }, end: { dateTime: "2026-12-21T09:30:00.0000000" } },
                  { status: "free", start: { dateTime: "2026-12-21T10:00:00.0000000" }, end: { dateTime: "2026-12-21T11:00:00.0000000" } },
                  { status: "tentative", start: { dateTime: "2026-12-21T12:00:00.0000000" }, end: { dateTime: "2026-12-21T13:00:00.0000000" } },
                ],
                workingHours: { startTime: "08:00:00.0000000", endTime: "16:00:00.0000000", timeZone: { name: "FLE Standard Time" } },
              },
            ],
          },
        },
      ],
    ]);
    const [s] = await createGraphM365(deps(m.f)).getSchedule(["eero@gtmx.example"], "2026-12-21T00:00:00.000Z", "2026-12-22T00:00:00.000Z");
    const body = JSON.parse(String(m.calls[0].init.body));
    expect(body.availabilityViewInterval).toBe(30);
    expect(body.startTime).toEqual({ dateTime: "2026-12-21T00:00:00.000", timeZone: "UTC" });
    expect((m.calls[0].init.headers as Record<string, string>).Prefer).toBe('outlook.timezone="UTC"');
    expect(s.email).toBe("eero@gtmx.example");
    expect(s.busy).toEqual([
      { start: "2026-12-21T09:00:00.000Z", end: "2026-12-21T09:30:00.000Z" },
      { start: "2026-12-21T12:00:00.000Z", end: "2026-12-21T13:00:00.000Z" },
    ]);
    expect(s.workingHours).toEqual({ start: "08:00", end: "16:00", timeZone: "FLE Standard Time" });
  });

  it("searches the directory with ConsistencyLevel: eventual", async () => {
    const m = mockFetch([[/\/users\?/, { body: { value: [{ id: "u2", displayName: "Liisa Koskela", mail: "Liisa.Koskela@gtmx.example", jobTitle: null }, { id: "u3", displayName: "Room 4" }] } }]]);
    const r = await createGraphM365(deps(m.f)).searchDirectory('li"isa');
    expect(r).toEqual([{ id: "u2", displayName: "Liisa Koskela", email: "liisa.koskela@gtmx.example", jobTitle: undefined }]);
    expect((m.calls[0].init.headers as Record<string, string>).ConsistencyLevel).toBe("eventual");
    expect(new URL(m.calls[0].url).searchParams.get("$search")).toBe('"displayName:li isa" OR "mail:li isa"');
  });
});

describe("retryAfterMs", () => {
  it("parses seconds, HTTP dates and falls back to backoff", () => {
    expect(retryAfterMs("3", 0)).toBe(3000);
    expect(retryAfterMs(new Date(10_000).toUTCString(), 0, 5_000)).toBe(5000);
    expect(retryAfterMs(null, 2)).toBe(4000);
    expect(retryAfterMs("9999", 0)).toBe(120_000);
  });
});

describe("OAuth + encrypted token store", () => {
  let db: Db;
  const cfgEnv = { GTMX_M365_TENANT_ID: "tenant-guid", GTMX_M365_CLIENT_ID: "client-guid" };
  beforeAll(async () => {
    Object.assign(process.env, cfgEnv);
    db = await createDb({ pgliteDir: "memory" });
  });
  afterAll(async () => {
    for (const k of Object.keys(cfgEnv)) delete process.env[k];
    await db.$close?.();
  });

  it("builds a PKCE authorize URL with only the four delegated scopes", () => {
    const { challenge } = pkcePair();
    const u = new URL(authorizeUrl({ tenantId: "tenant-guid", clientId: "client-guid" }, { redirectUri: "http://localhost:3000/api/m365/callback", state: "s", challenge }));
    expect(u.origin + u.pathname).toBe("https://login.microsoftonline.com/tenant-guid/oauth2/v2.0/authorize");
    expect(u.searchParams.get("scope")).toBe("Mail.Read Calendars.ReadBasic User.ReadBasic.All offline_access");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(SCOPES).not.toContain("Mail.Send");
  });

  it("exchanges the code with the verifier", async () => {
    const m = mockFetch([[/\/oauth2\/v2\.0\/token$/, { body: { access_token: "at-1", refresh_token: "rt-1", expires_in: 3600, scope: SCOPES.join(" ") } }]]);
    const t = await exchangeCode({ tenantId: "tenant-guid", clientId: "client-guid" }, { code: "c", verifier: "v", redirectUri: "http://x/cb" }, m.f, new Date(0));
    expect(t).toMatchObject({ accessToken: "at-1", refreshToken: "rt-1", expiresAt: new Date(3600_000) });
    const body = new URLSearchParams(String(m.calls[0].init.body));
    expect(body.get("code_verifier")).toBe("v");
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.has("client_secret")).toBe(false);
  });

  it("stores tokens encrypted and refreshes when expired", async () => {
    await expect(getAccessToken(db)).rejects.toBeInstanceOf(NotConnectedError);
    const now = new Date("2026-12-18T10:00:00Z");
    await saveTokens(db, { accessToken: "at-1", refreshToken: "rt-1", expiresAt: new Date(now.getTime() + 3600_000), scopes: "x" }, { id: "u-1", email: "test.user@gtmx.example", name: "Test User" });
    const [row] = await db.select().from(S.oauthTokens);
    expect(row.accessTokenEnc).not.toContain("at-1");
    expect(row.refreshTokenEnc).not.toContain("rt-1");
    expect(await getAccessToken(db, { now })).toBe("at-1");

    const m = mockFetch([[/\/token$/, { body: { access_token: "at-2", expires_in: 3600 } }]]);
    const later = new Date(now.getTime() + 3600_000);
    expect(await getAccessToken(db, { now: later, fetch: m.f })).toBe("at-2");
    expect(new URLSearchParams(String(m.calls[0].init.body)).get("refresh_token")).toBe("rt-1");
    // No new refresh token returned: the old one is kept.
    const m2 = mockFetch([[/\/token$/, { body: { access_token: "at-3", expires_in: 3600 } }]]);
    expect(await getAccessToken(db, { force: true, now: later, fetch: m2.f })).toBe("at-3");
    expect(new URLSearchParams(String(m2.calls[0].init.body)).get("refresh_token")).toBe("rt-1");
    expect((await connection(db))?.accountEmail).toBe("test.user@gtmx.example");
  });

  it("drops the connection when the refresh token is revoked", async () => {
    const m = mockFetch([[/\/token$/, { status: 400, body: { error: "invalid_grant", error_description: "AADSTS70008: expired" } }]]);
    await expect(getAccessToken(db, { force: true, fetch: m.f })).rejects.toBeInstanceOf(NotConnectedError);
    expect(await connection(db)).toBeNull();
  });

  it("feeds the existing mail ingest end to end", async () => {
    const m = mockFetch([
      [/\/me\?/, { body: { id: "u-1", displayName: "Test User", mail: "test.user@gtmx.example" } }],
      [/sentitems\/messages\/delta/, { body: { value: [], "@odata.deltaLink": `${GRAPH}/sent-d` } }],
      [/inbox\/messages\/delta/, { body: { value: [msg("e2e")], "@odata.deltaLink": `${GRAPH}/inbox-d` } }],
    ]);
    const reports = await syncMail(db, createGraphM365(deps(m.f)));
    expect(reports.map((r) => r.fetched)).toEqual([0, 1]);
    const state = await db.select().from(S.syncState);
    expect(state.map((s) => s.value).sort()).toEqual([`${GRAPH}/inbox-d`, `${GRAPH}/sent-d`]);
  });
});
