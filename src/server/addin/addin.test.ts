import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { resetKeyCache } from "../security/crypto";
import { isPublicPath } from "../auth/routes";
import { securityHeadersFor } from "../security/csp";
import { createPairingCode, listAddinDevices, normaliseCode, PAIRING_TTL_MS, redeemPairingCode, revokeAddinToken, TOKEN_TTL_MS, verifyAddinToken } from "./tokens";
import { looksLikeEmail, lookupEmail, lookupMany } from "./lookup";

process.env.GTMX_ENCRYPTION_KEY = "33".repeat(32);
resetKeyCache();

let db: Db;
let accountId: string;
let contactId: string;
beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
  const [owner] = await db.insert(S.teammates).values({ name: "Olivia Owner", email: "olivia@seller.test", isMe: false }).returning();
  const [a] = await db.insert(S.accounts).values({ name: "Nordlys Oy", nameKey: "nordlys", domains: ["nordlys.test"], status: "engaged", ownerId: owner.id }).returning();
  accountId = a.id;
  await db.insert(S.accounts).values({ name: "Gmail Fan Oy", nameKey: "gmailfan", domains: ["gmail.com"] });
  const [c] = await db.insert(S.contacts).values({ accountId, fullName: "Aino Virtanen", title: "CFO", email: "Aino.Virtanen@Nordlys.test" }).returning();
  contactId = c.id;
  await db.insert(S.opportunities).values([
    { accountId, stage: "booked" },
    { accountId, stage: "proposal", nextStep: "Send pricing" },
  ]);
  const t = (n: number) => new Date(Date.UTC(2026, 11, 1 + n));
  for (let i = 0; i < 5; i++) await db.insert(S.interactions).values({ accountId, channel: "email", direction: i % 2 ? "inbound" : "outbound", occurredAt: t(i), subject: `Touch ${i}` });
  await db.insert(S.tasks).values({ type: "follow_up", title: "Call Aino", accountId, dueAt: t(20) });
  await db.insert(S.keyDates).values({ accountId, date: "2027-01-15", reason: "Back after holidays" });
  await db.insert(S.drivers).values({ name: "Annual reporting season", category: "seasonal", date: "2027-02-01" });
});
afterAll(async () => {
  await db.$close?.();
});

describe("lookup", () => {
  it("finds a contact by email, case-insensitively, with a full dossier", async () => {
    const r = await lookupEmail(db, " AINO.virtanen@nordlys.test ", new Date("2026-12-18T09:00:00Z"));
    expect(r.known).toBe(true);
    if (!r.known) return;
    expect(r.match).toBe("contact");
    expect(r.account).toMatchObject({ name: "Nordlys Oy", owner: "Olivia Owner", status: "engaged", stage: "proposal", nextStep: "Send pricing" });
    expect(r.contact?.name).toBe("Aino Virtanen");
    expect(r.touches.map((t) => t.subject)).toEqual(["Touch 4", "Touch 3", "Touch 2"]);
    expect(r.driver).toMatchObject({ name: "Annual reporting season", date: "2027-02-01" });
    expect(r.tasks[0].title).toBe("Call Aino");
    expect(r.keyDates[0].reason).toBe("Back after holidays");
    expect(r.links).toEqual({ open: `/accounts/${accountId}`, draft: `/drafts/new?contactId=${contactId}&angle=follow_up` });
  });

  it("falls back to the account domain for an unknown person, without a draft link", async () => {
    const r = await lookupEmail(db, "someone.new@nordlys.test");
    expect(r.known && r.match).toBe("domain");
    if (r.known) {
      expect(r.contact).toBeNull();
      expect(r.links.draft).toBeNull();
    }
  });

  it("is unknown for other domains and never matches by a free-mail domain", async () => {
    const a = await lookupEmail(db, "x@elsewhere.test");
    expect(a).toMatchObject({ known: false, addUrl: "/import?email=x%40elsewhere.test" });
    expect((await lookupEmail(db, "random@gmail.com")).known).toBe(false);
  });

  it("lists known people among other recipients", async () => {
    const r = await lookupMany(db, ["x@elsewhere.test", "aino.virtanen@nordlys.test"]);
    expect(r).toEqual([{ email: "aino.virtanen@nordlys.test", accountName: "Nordlys Oy", contactName: "Aino Virtanen" }]);
  });

  it("validates email shape", () => {
    expect(looksLikeEmail("a@b.co")).toBe(true);
    expect(looksLikeEmail("not an email")).toBe(false);
    expect(looksLikeEmail("a@b")).toBe(false);
  });
});

describe("pairing and tokens", () => {
  const t0 = new Date("2026-12-18T09:00:00Z");

  it("pairs once, then the code is dead", async () => {
    const { code } = await createPairingCode(db, t0);
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const out = await redeemPairingCode(db, code.toLowerCase().replace(/-/g, " "), "Outlook on iPhone", t0);
    expect(out?.token).toMatch(/^gtmxa_/);
    expect(await redeemPairingCode(db, code, "again", t0)).toBeNull();
    expect(await verifyAddinToken(db, out!.token, "addin:read", t0)).not.toBeNull();
  });

  it("rejects expired and unknown codes", async () => {
    const { code } = await createPairingCode(db, t0);
    expect(await redeemPairingCode(db, code, "late", new Date(t0.getTime() + PAIRING_TTL_MS + 1))).toBeNull();
    expect(await redeemPairingCode(db, "AAAA-BBBB-CCCC", "x", t0)).toBeNull();
    expect(normaliseCode("ab-cd 12")).toBe("ABCD12");
  });

  it("stores only hashes", async () => {
    const { code } = await createPairingCode(db, t0);
    const out = await redeemPairingCode(db, code, "hash check", t0);
    const rows = await db.select().from(S.addinTokens);
    expect(JSON.stringify(rows)).not.toContain(out!.token);
    expect(JSON.stringify(await db.select().from(S.addinPairings))).not.toContain(normaliseCode(code));
  });

  it("expires, can be revoked, and needs the right scope", async () => {
    const { code } = await createPairingCode(db, t0);
    const out = (await redeemPairingCode(db, code, "Mac", t0))!;
    expect(await verifyAddinToken(db, out.token, "addin:read", new Date(t0.getTime() + TOKEN_TTL_MS + 1))).toBeNull();
    expect(await verifyAddinToken(db, out.token, "addin:write", t0)).toBeNull();
    expect(await verifyAddinToken(db, "gtmxa_garbage", "addin:read", t0)).toBeNull();
    expect(await verifyAddinToken(db, null)).toBeNull();
    expect((await listAddinDevices(db, t0)).some((d) => d.id === out.id)).toBe(true);
    expect(await revokeAddinToken(db, out.id, t0)).toBe(true);
    expect(await verifyAddinToken(db, out.token, "addin:read", t0)).toBeNull();
    expect((await listAddinDevices(db, t0)).some((d) => d.id === out.id)).toBe(false);
    expect(await revokeAddinToken(db, out.id, t0)).toBe(false);
  });
});

describe("CSP per route", () => {
  it("frames nothing by default and sends X-Frame-Options", () => {
    const h = securityHeadersFor("/accounts", false);
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["Content-Security-Policy"]).not.toContain("appsforoffice");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(securityHeadersFor("/api/addin/lookup", false)["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
  });
  it("lets only Outlook hosts frame /addin/*, and only there loads office.js", () => {
    const h = securityHeadersFor("/addin/taskpane", false);
    const csp = h["Content-Security-Policy"];
    expect(csp).toContain("frame-ancestors https://outlook.office.com https://outlook.office365.com https://outlook.live.com");
    expect(csp).not.toContain("frame-ancestors 'none'");
    expect(csp).toContain("script-src 'self' 'unsafe-inline' https://appsforoffice.microsoft.com");
    expect(csp).toContain("connect-src 'self'");
    expect(h["X-Frame-Options"]).toBeUndefined();
  });
  it("next.config applies the right rule to each route", async () => {
    const { default: cfg } = await import("../../../next.config");
    const rules = await cfg.headers!();
    const match = (src: string, path: string) => new RegExp(`^${src.replace(/:path\*/, ".*")}$`).test(path);
    const csp = (path: string) => rules.filter((r) => match(r.source, path)).flatMap((r) => r.headers).filter((h) => h.key === "Content-Security-Policy").map((h) => h.value);
    expect(csp("/addin/taskpane")).toHaveLength(1);
    expect(csp("/addin/taskpane")[0]).toContain("outlook.office.com");
    for (const p of ["/", "/accounts/1", "/settings", "/api/addin/lookup", "/signin"]) {
      expect(csp(p)).toHaveLength(1);
      expect(csp(p)[0]).toContain("frame-ancestors 'none'");
    }
  });
});

describe("gate routes", () => {
  it("makes the pane shell, pairing and lookup reachable; the management APIs stay private", () => {
    for (const p of ["/addin/taskpane", "/api/addin/lookup", "/api/addin/pair", "/addin/icons/icon-32.png"]) expect(isPublicPath(p)).toBe(true);
    for (const p of ["/api/settings/addin/pairing", "/api/settings/addin/devices", "/api/addin/other", "/addin/other"]) expect(isPublicPath(p)).toBe(false);
  });
});
