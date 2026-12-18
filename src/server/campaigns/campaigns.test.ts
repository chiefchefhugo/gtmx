import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { nameKey } from "../lib/normalize";
import { DEFAULT_CONFIG, type ContactSignals } from "../scoring/next";
import { HttpError } from "../http";
import { isOverridable, progressLine } from "./constants";
import { contactExclusion, pickForAccount, whyNowFor, type RuleConfig } from "./rules";
import { nextPending, progressOf, step, transition } from "./queue";
import { checkVariety, sameProof } from "./variety";
import { aggregateResults } from "./results";
import { previewAudience } from "./audience";
import { actOnItem, createCampaign, getCampaign, listCampaigns, markItemSent, setItemIncluded, updateCampaign } from "./store";

const NOW = new Date("2026-12-18T10:00:00Z"); // Friday
const cfg: RuleConfig = { ...DEFAULT_CONFIG, minGapBusinessDays: 5, recentDays: 14 };

const person = (o: Partial<ContactSignals> = {}): ContactSignals => ({
  contactId: o.contactId ?? "c1",
  accountId: "a1",
  accountName: "Acme Oy",
  contactName: "Aino Example",
  title: "CFO",
  function: "finance",
  seniority: "c_level",
  status: "active",
  doNotContact: false,
  hasEmail: true,
  hasPhone: false,
  hasLinkedin: false,
  lastTouchAt: null,
  lastOutboundAt: null,
  lastInboundAt: null,
  accountLastOutboundAt: null,
  outboundCount: 0,
  replyCount: 0,
  positiveReplyCount: 0,
  meetingCount: 0,
  lastInboundCategory: null,
  holdUntil: null,
  accountStarred: false,
  ownedByMe: true,
  accountStatus: "prospect",
  drivers: [],
  triggers: [],
  keyDate: null,
  openTeamRequests: 0,
  noReply: null,
  ...o,
});

describe("exclusions", () => {
  it("never overrides an unsubscribe, bounce or missing address", () => {
    expect(contactExclusion(person({ doNotContact: true }), NOW, cfg)?.code).toBe("unsubscribed");
    expect(contactExclusion(person({ lastInboundCategory: "unsubscribe", lastInboundAt: new Date("2026-12-01") }), NOW, cfg)?.code).toBe("unsubscribed");
    expect(contactExclusion(person({ status: "bounced" }), NOW, cfg)?.code).toBe("bounced");
    expect(contactExclusion(person({ hasEmail: false }), NOW, cfg)?.code).toBe("no_email");
    expect(isOverridable("unsubscribed")).toBe(false);
    expect(isOverridable("no_email")).toBe(false);
  });

  it("explains the minimum gap, a pending reply, recent contact and a hold, all overridable", () => {
    const gap = contactExclusion(person({ lastOutboundAt: new Date("2026-12-16T10:00:00Z") }), NOW, cfg)!;
    expect(gap.code).toBe("min_gap");
    expect(gap.note).toMatch(/2 days ago.*5 working days/);
    expect(gap.overridable).toBe(true);
    const nr = contactExclusion(person({ noReply: { businessDays: 7, subject: "Hello" } }), NOW, cfg)!;
    expect(nr.code).toBe("no_reply");
    expect(nr.note).toContain("“Hello”");
    expect(contactExclusion(person({ lastInboundAt: new Date("2026-12-14T10:00:00Z") }), NOW, cfg)?.code).toBe("recent");
    expect(contactExclusion(person({ lastInboundAt: new Date("2026-12-14T10:00:00Z"), lastInboundCategory: "out_of_office" }), NOW, cfg)).toBeNull();
    expect(contactExclusion(person({ accountLastOutboundAt: new Date("2026-12-17T10:00:00Z") }), NOW, cfg)?.note).toMatch(/colleague/);
    expect(contactExclusion(person({ holdUntil: new Date("2027-01-10T00:00:00Z") }), NOW, cfg)?.code).toBe("on_hold");
    expect(isOverridable("min_gap")).toBe(true);
  });

  it("picks the best eligible person, falls back to the softest exclusion", () => {
    const cfo = person({ contactId: "cfo", contactName: "Aino CFO" });
    const clerk = person({ contactId: "clerk", contactName: "Bo Clerk", title: "Clerk", function: null, seniority: null });
    const best = pickForAccount([clerk, cfo], NOW, cfg);
    expect(best.contact?.contactId).toBe("cfo");
    expect(best.exclusion).toBeNull();
    expect(best.reason).toMatch(/^Best of 2/);
    // The CFO is inside the gap: the eligible clerk wins over a better-scoring excluded person.
    const gapped = pickForAccount([{ ...cfo, lastOutboundAt: new Date("2026-12-17T10:00:00Z") }, clerk], NOW, cfg);
    expect(gapped.contact?.contactId).toBe("clerk");
    // Everyone excluded: an overridable reason beats a hard one.
    const none = pickForAccount([{ ...cfo, doNotContact: true }, { ...clerk, lastOutboundAt: new Date("2026-12-17T10:00:00Z") }], NOW, cfg);
    expect(none.exclusion?.code).toBe("min_gap");
    expect(none.contact?.contactId).toBe("clerk");
    expect(pickForAccount([], NOW, cfg).exclusion?.code).toBe("no_contact");
  });

  it("leads the why-now line with the driver", () => {
    expect(whyNowFor("Mandate X in 14 days", null)).toBe("Mandate X in 14 days");
    expect(whyNowFor(null, null)).toBe("In your audience");
  });
});

describe("queue state machine", () => {
  const ctx = { campaign: "active" as const, hasDraft: false, included: true };
  it("writes a draft only on the first open or a rewrite", () => {
    expect(transition("queued", "open", ctx)).toEqual({ ok: true, state: "drafted", generate: true });
    expect(transition("drafted", "open", { ...ctx, hasDraft: true })).toEqual({ ok: true, state: "drafted", generate: false });
    expect(transition("drafted", "rewrite", { ...ctx, hasDraft: true })).toEqual({ ok: true, state: "drafted", generate: true });
    expect(transition("queued", "rewrite", ctx).ok).toBe(false);
  });
  it("logs sent only with a draft, skips and restores", () => {
    expect(transition("queued", "sent", ctx).ok).toBe(false);
    expect(transition("drafted", "sent", { ...ctx, hasDraft: true })).toMatchObject({ ok: true, state: "sent" });
    expect(transition("sent", "sent", { ...ctx, hasDraft: true }).ok).toBe(false);
    expect(transition("queued", "skip", ctx)).toMatchObject({ ok: true, state: "skipped" });
    expect(transition("skipped", "restore", ctx)).toMatchObject({ ok: true, state: "queued" });
    expect(transition("skipped", "restore", { ...ctx, hasDraft: true })).toMatchObject({ ok: true, state: "drafted" });
    expect(transition("sent", "skip", ctx).ok).toBe(false);
  });
  it("a pause writes nothing new but still logs a send; done freezes the sheet", () => {
    const paused = { ...ctx, campaign: "paused" as const };
    expect(transition("queued", "open", paused)).toMatchObject({ ok: false, status: 409 });
    expect(transition("drafted", "sent", { ...paused, hasDraft: true }).ok).toBe(true);
    const done = { ...ctx, campaign: "done" as const };
    expect(transition("queued", "open", done).ok).toBe(false);
    expect(transition("sent", "open", { ...done, hasDraft: true }).ok).toBe(true);
    expect(transition("drafted", "skip", done).ok).toBe(false);
  });
  it("refuses rows that are not in the campaign", () => {
    expect(transition("queued", "open", { ...ctx, included: false }).ok).toBe(false);
  });
  it("steps J/K and finds the next pending row, wrapping", () => {
    const rows = [
      { id: "a", position: 1, state: "sent" as const, included: true },
      { id: "b", position: 2, state: "queued" as const, included: true },
      { id: "x", position: 3, state: "queued" as const, included: false },
      { id: "c", position: 4, state: "drafted" as const, included: true },
    ];
    expect(step(rows, "a", 1)?.id).toBe("b");
    expect(step(rows, "b", 1)?.id).toBe("c");
    expect(step(rows, "c", 1)?.id).toBe("c");
    expect(step(rows, "a", -1)?.id).toBe("a");
    expect(nextPending(rows, "c")?.id).toBe("b");
    expect(nextPending([{ id: "a", position: 1, state: "sent" as const, included: true }], "a")).toBeNull();
    const p = progressOf(rows, 3, 1);
    expect(p).toMatchObject({ total: 3, sent: 1, queued: 1, drafted: 1 });
    expect(progressLine({ total: 48, sent: 12, replies: 3, meetings: 1 })).toBe("12 of 48 sent · 3 replies · 1 meeting");
  });
});

describe("variety guard", () => {
  const a = "Hi Aino,\n\nYour Polish entity has to issue structured invoices from 1 February. Most finance teams start with the supplier list.\n\nWe moved 40 suppliers in three weeks for a similar group.\n\nWould a short call help?";
  const b = "Hi Bo,\n\nYour Polish entity has to issue structured invoices from 1 February. Most finance teams start with the supplier list.\n\nA readiness score takes four weeks.\n\nWorth a look?";
  const c = "Hi Cai,\n\nSaw that Kuljetus opened a depot in Gdansk this autumn. That puts you inside the new invoicing rules sooner than most.\n\nWe moved 40 suppliers in three weeks for a similar group.\n\nOpen to a call?";
  it("flags an opening that repeats another draft in the campaign", () => {
    const r = checkVariety(b, [{ position: 1, text: a }]);
    expect(r.ok).toBe(false);
    expect(r.clashPosition).toBe(1);
    expect(r.reasons[0]).toMatch(/Opens like draft 1/);
  });
  it("flags the same proof point back to back, not further apart", () => {
    const r = checkVariety(c, [{ position: 1, text: a }], [a]);
    expect(r.clashPosition).toBeNull();
    expect(r.proofRepeat).toBe(true);
    expect(checkVariety(c, [{ position: 1, text: a }, { position: 2, text: b }], [b, a]).ok).toBe(true);
    expect(sameProof(null, "x")).toBe(false);
  });
});

describe("results", () => {
  const d = (s: string) => new Date(s);
  it("counts replies and meetings after the send, per country", () => {
    const items = [
      { accountId: "a", contactId: null, country: "FI", state: "sent" as const, included: true, sentAt: d("2026-12-01") },
      { accountId: "b", contactId: null, country: "FI", state: "sent" as const, included: true, sentAt: d("2026-12-01") },
      { accountId: "c", contactId: null, country: "SE", state: "queued" as const, included: true, sentAt: null },
      { accountId: "e", contactId: null, country: "SE", state: "skipped" as const, included: true, sentAt: null },
      { accountId: "f", contactId: null, country: "SE", state: "queued" as const, included: false, sentAt: null },
    ];
    const r = aggregateResults(
      items,
      [
        { accountId: "a", at: d("2026-12-02"), category: null },
        { accountId: "b", at: d("2026-11-20"), category: null }, // before the send
        { accountId: "b", at: d("2026-12-03"), category: "out_of_office" },
      ],
      [{ accountId: "a", at: d("2026-12-05"), kind: "opportunity" }],
    );
    expect(r).toMatchObject({ total: 4, sent: 2, skipped: 1, replied: 1, meetings: 1, opportunities: 1, replyRate: 0.5 });
    expect(r.byCountry.map((c) => [c.country, c.accounts, c.sent, c.replied])).toEqual([
      ["FI", 2, 2, 1],
      ["SE", 2, 0, 0],
    ]);
  });
});

describe("campaign from a driver, end to end on the database", () => {
  let db: Db;
  let driverId: string;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    db = await createDb({ pgliteDir: "memory" });
    await db.insert(S.teammates).values({ name: "Test Seller", email: "seller@gtmx.example", isMe: true });
    const [drv] = await db.insert(S.drivers).values({ name: "Invented mandate", category: "regulation", countries: ["FI"], date: "2027-01-15" }).returning();
    driverId = drv.id;
    const mk = async (name: string, country: string, people: Partial<typeof S.contacts.$inferInsert>[]) => {
      const [a] = await db.insert(S.accounts).values({ name, nameKey: nameKey(name), hqCountry: country, industry: "Logistics" }).returning();
      ids[name] = a.id;
      await db.insert(S.accountFacts).values({ accountId: a.id, claim: `${name} runs 3 warehouses in Finland.`, source: "user" });
      for (const p of people) {
        const [c] = await db.insert(S.contacts).values({ accountId: a.id, fullName: p.fullName ?? "X", email: p.email ?? null, title: p.title ?? "CFO", doNotContact: p.doNotContact ?? false }).returning();
        ids[c.fullName] = c.id;
      }
      return a.id;
    };
    await mk("Alfa Oy", "FI", [{ fullName: "Aino Alfa", email: "aino@alfa.example" }]);
    await mk("Beta Oy", "FI", [{ fullName: "Bo Beta", email: "bo@beta.example" }]);
    await mk("Gamma Oy", "FI", [{ fullName: "Cai Gamma", email: "cai@gamma.example" }]);
    await mk("Delta Oy", "FI", [{ fullName: "Dee Delta", email: "dee@delta.example", doNotContact: true }]);
    const eps = await mk("Epsilon Oy", "FI", [{ fullName: "Eva Epsilon", email: "eva@eps.example" }]);
    await mk("Outside AB", "SE", [{ fullName: "Sven Outside", email: "sven@out.example" }]);
    const [touch] = await db.insert(S.interactions).values({ accountId: eps, channel: "email", direction: "outbound", occurredAt: new Date("2026-12-17T09:00:00Z"), subject: "Hello", body: "Hi Eva" }).returning();
    await db.insert(S.interactionContacts).values({ interactionId: touch.id, contactId: ids["Eva Epsilon"] });
  });
  afterAll(async () => {
    await db.$close?.();
  });

  it("previews the audience with counts and explained exclusions", async () => {
    const p = await previewAudience(db, { driverId }, NOW);
    expect(p.counts.accounts).toBe(5);
    expect(p.counts.included).toBe(3);
    expect(p.counts.byReason).toEqual({ unsubscribed: 1, min_gap: 1 });
    expect(p.rows.slice(0, 3).every((r) => !r.exclusion && r.whyNow.startsWith("Invented mandate"))).toBe(true);
    expect(p.rows.find((r) => r.accountName === "Epsilon Oy")?.exclusion?.overridable).toBe(true);
    expect(p.rows.find((r) => r.accountName === "Delta Oy")?.exclusion?.overridable).toBe(false);
    expect(p.driver?.daysAway).toBe(28);
    await expect(previewAudience(db, { filter: {} }, NOW)).rejects.toBeInstanceOf(HttpError);
    const byFilter = await previewAudience(db, { filter: { countries: ["se"] } }, NOW);
    expect(byFilter.rows.map((r) => r.accountName)).toEqual(["Outside AB"]);
  });

  it("creates, drafts lazily with variety, logs a send and reports results", async () => {
    const c = await createCampaign(db, { spec: { driverId }, steer: "Mention the warehouses", overrides: { [ids["Epsilon Oy"]]: true, [ids["Delta Oy"]]: true, [ids["Gamma Oy"]]: false } }, NOW);
    expect(c.status).toBe("active");
    let sheet = await getCampaign(db, c.id);
    const inQueue = sheet.items.filter((i) => i.included);
    expect(inQueue.map((i) => i.accountName).sort()).toEqual(["Alfa Oy", "Beta Oy", "Epsilon Oy"]);
    expect(sheet.items.find((i) => i.accountName === "Delta Oy")?.included).toBe(false); // hard rule kept
    expect(sheet.items.find((i) => i.accountName === "Gamma Oy")?.exclusion).toBe("manual");
    expect(sheet.items.every((i) => i.draftId === null)).toBe(true); // nothing written ahead

    const [first, second] = inQueue;
    const o1 = await actOnItem(db, c.id, first.id, "open", NOW);
    expect(o1.status).toBe("ok");
    if (o1.status !== "ok") return;
    expect(o1.generated).toBe(true);
    expect(o1.draft?.campaignId).toBe(c.id);
    expect(o1.draft?.text).toContain("Invented mandate"); // the campaign's driver leads the draft
    const again = await actOnItem(db, c.id, first.id, "open", NOW);
    expect(again.status === "ok" && again.generated).toBe(false);

    const o2 = await actOnItem(db, c.id, second.id, "open", NOW);
    expect(o2.status).toBe("ok");
    if (o2.status !== "ok") return;
    expect(o2.item.variety).not.toBeNull();
    const drafts = await db.select().from(S.drafts).where(eq(S.drafts.campaignId, c.id));
    expect(drafts).toHaveLength(2);

    await updateCampaign(db, c.id, { status: "paused" });
    await expect(actOnItem(db, c.id, inQueue[2].id, "open", NOW)).rejects.toMatchObject({ status: 409 });
    await markItemSent(db, c.id, first.id, { followUp: { date: "2027-01-04" } }, NOW); // a send still logs while paused
    await updateCampaign(db, c.id, { status: "active" });
    await actOnItem(db, c.id, second.id, "skip", NOW);
    const [d2] = await db.select().from(S.drafts).where(eq(S.drafts.id, o2.draft!.id));
    expect(d2.status).toBe("discarded");

    await db.insert(S.interactions).values({ accountId: first.accountId, channel: "email", direction: "inbound", occurredAt: new Date("2026-12-19T09:00:00Z"), subject: "Re", body: "Yes, call me." });
    sheet = await getCampaign(db, c.id);
    expect(sheet.progress).toMatchObject({ total: 3, sent: 1, skipped: 1, replies: 1 });
    expect(sheet.results.byCountry[0]).toMatchObject({ country: "FI", sent: 1, replied: 1 });
    const keyDates = await db.select().from(S.keyDates).where(eq(S.keyDates.accountId, first.accountId));
    expect(keyDates.some((k) => k.date === "2027-01-04")).toBe(true);

    // Gamma was left out by hand: bring it back from the run sheet. Delta cannot be.
    const gamma = sheet.items.find((i) => i.accountName === "Gamma Oy")!;
    await setItemIncluded(db, c.id, gamma.id, true);
    await expect(setItemIncluded(db, c.id, sheet.items.find((i) => i.accountName === "Delta Oy")!.id, true)).rejects.toMatchObject({ status: 409 });
    const list = await listCampaigns(db);
    expect(list[0].progress).toMatchObject({ total: 4, sent: 1, replies: 1 });
  });
});

describe("audience URL", () => {
  it("round-trips a filter and ignores junk", async () => {
    const { specFromParams, hrefForSpec } = await import("@/components/campaigns/spec");
    expect(specFromParams({})).toBeNull();
    expect(specFromParams({ driver: "not-a-uuid" })).toBeNull();
    const s = specFromParams({ country: ["fi", "SE", "xyz"], size: "250-999", starred: "1", status: ["engaged", "customer"] });
    expect(s).toEqual({ filter: { countries: ["FI", "SE"], sizeBands: ["250-999"], starred: true, statuses: ["engaged"] } });
    expect(hrefForSpec(s!)).toBe("/campaigns/new?country=FI&country=SE&size=250-999&status=engaged&starred=1");
  });
});
