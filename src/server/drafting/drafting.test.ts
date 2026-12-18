import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { nameKey } from "../lib/normalize";
import { HttpError } from "../http";
import { assembleDraftInput } from "./assemble";
import { opening } from "./gate";
import { generateDraft, updateDraft } from "./pipeline";
import { listDrafts, loadComposeContext } from "./queries";
import { markSent } from "./sent";

const now = new Date("2026-12-18T10:00:00Z");
let db: Db;
let accountId: string;
let contactId: string;
let bareContactId: string;

beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
  await db.insert(S.teammates).values({ name: "Test Seller", email: "seller@gtmx.example", isMe: true, calendarAccess: true });
  const [acc] = await db.insert(S.accounts).values({ name: "Kuljetus Testi Oy", nameKey: nameKey("Kuljetus Testi Oy"), industry: "Logistics", hqCountry: "FI" }).returning();
  accountId = acc.id;
  await db.insert(S.accountLocations).values({ accountId, country: "DE", entityName: "Kuljetus Testi GmbH", type: "subsidiary" });
  await db.insert(S.drivers).values([
    { name: "Germany e-invoicing", category: "regulation", countries: ["DE"], date: "2027-01-01", phase: "Issue: larger businesses" },
    { name: "France e-invoicing", category: "regulation", countries: ["FR"], date: "2027-09-01", phase: "SMEs" },
    { name: "Germany e-invoicing", category: "regulation", countries: ["DE"], date: "2025-01-01", phase: "Receive" },
  ]);
  const [c] = await db.insert(S.contacts).values({ accountId, fullName: "Anna Testinen", firstName: "Anna", title: "CFO", email: "anna@testi.example", language: "en" }).returning();
  contactId = c.id;
  const [acc2] = await db.insert(S.accounts).values({ name: "Tyhjä Oy", nameKey: nameKey("Tyhjä Oy") }).returning();
  const [c2] = await db.insert(S.contacts).values({ accountId: acc2.id, fullName: "Bo Bare", email: "bo@bare.example" }).returning();
  bareContactId = c2.id;
  await db.insert(S.contacts).values({ accountId, fullName: "No Thanks", email: "no@testi.example", doNotContact: true });
  await db.insert(S.accountFacts).values([
    { accountId, claim: "Runs SAP S/4HANA in the main entity per the customer list provided.", source: "import", category: "erp" },
    { accountId, claim: "Announced an acquisition of a Polish distributor earlier this year.", source: "web", sourceUrl: "https://example.com/news/1", expiresAt: new Date("2026-01-01") },
  ]);
  await db.insert(S.accountMemory).values({ accountId, entry: "Two touches so far." });
  const [old] = await db
    .insert(S.interactions)
    .values({ accountId, channel: "email", direction: "outbound", occurredAt: new Date("2026-10-01"), subject: "Hello", body: "Hi Anna,\n\nPeppol is coming for your buyers. Happy to explain.\n\nBest", summary: "Sent Peppol note" })
    .returning();
  await db.insert(S.messageFingerprints).values({ interactionId: old.id, accountId, openerType: "observation", angle: "peer_proof", callToAction: "Happy to explain?", phrases: ["Peppol is coming for your buyers."] });
  const products = [
    { name: "Peppol Access Point", oneLiner: "Certified Peppol access point.", countries: ["FI", "SE"], proofPoints: ["Onboarding in under two weeks"] },
    { name: "Mandate Compliance Pack", oneLiner: "Readiness for upcoming e-invoicing mandates.", whoItFits: "Groups with subsidiaries in mandate countries", countries: ["DE", "FR"], proofPoints: ["Readiness score in four weeks"] },
  ];
  await db.insert(S.products).values(products);
  const [me] = await db.select().from(S.teammates).where(eq(S.teammates.isMe, true));
  await db.insert(S.voiceProfiles).values({ teammateId: me.id, rules: [{ rule: "Lead with the point" }], bannedPhrases: ["circle back"] });
});
afterAll(async () => {
  await db.$close?.();
});

describe("assembleDraftInput", () => {
  it("gathers non-expired facts, derived driver facts, memory, fingerprints and ranked products", async () => {
    const a = await assembleDraftInput(db, { contactId, now });
    const claims = a.input.facts.map((f) => f.claim);
    expect(claims.some((c) => c.includes("SAP S/4HANA"))).toBe(true);
    expect(claims.some((c) => c.includes("Polish distributor"))).toBe(false); // expired
    expect(claims.some((c) => c.includes("Kuljetus Testi GmbH operates in Germany"))).toBe(true);
    expect(a.input.drivers).toEqual([expect.objectContaining({ name: "Germany e-invoicing", date: "2027-01-01", countries: ["DE"], entityName: "Kuljetus Testi GmbH" })]); // past and out-of-scope drivers excluded
    expect(a.input.memory).toEqual(["Two touches so far."]);
    expect(a.input.doNotRepeat).toEqual(expect.arrayContaining(["circle back", "Peppol is coming for your buyers.", "Happy to explain?"]));
    expect(a.input.products[0].name).toBe("Mandate Compliance Pack");
    expect(a.input.accountName).toBe("Kuljetus Testi");
    expect(a.input.styleCard).toContain("Lead with the point");
    expect(a.input.pastInteractions?.[0].summary).toBe("Sent Peppol note");
    expect(a.recentOpenings[0]).toContain("Peppol");
    expect(a.input.senderName).toBe("Test");
  });

  it("refuses do-not-contact people", async () => {
    const [dnc] = await db.select().from(S.contacts).where(eq(S.contacts.fullName, "No Thanks"));
    await expect(assembleDraftInput(db, { contactId: dnc.id, now })).rejects.toBeInstanceOf(HttpError);
  });
});

describe("generateDraft", () => {
  let draftId: string;

  it("creates a grounded draft with its first version and gate result", async () => {
    const r = await generateDraft(db, { contactId, now });
    if (r.status !== "ok") throw new Error("expected ok");
    draftId = r.draft.id;
    expect(r.draft.text).toContain("Hi Anna");
    expect(r.draft.text).not.toContain("[STUB");
    expect(r.draft.model).toBe("simulated");
    expect(r.quality).toMatchObject({ unique: true, grounded: true, clean: true });
    expect(r.versions).toHaveLength(1);
    expect(r.draft.sources.length).toBeGreaterThan(0);
  });

  it("regenerate keeps hand edits and earlier versions", async () => {
    await updateDraft(db, draftId, { text: "Hi Anna,\n\nMy own words about SAP S/4HANA.\n\nBest" });
    const r = await generateDraft(db, { draftId, angle: "erp", channel: "linkedin", now });
    if (r.status !== "ok") throw new Error("expected ok");
    expect(r.versions.map((v) => v.kind)).toEqual(["generated", "edited", "generated"]);
    expect(r.draft.channel).toBe("linkedin");
    expect(r.draft.text.length).toBeLessThanOrEqual(300);
  });

  it("retries once when the opening repeats a sent opening", async () => {
    // Pretend the opening the stub will produce next was already sent.
    const probe = await generateDraft(db, { contactId, channel: "email", angle: "erp", now });
    if (probe.status !== "ok") throw new Error("expected ok");
    const [v] = await db.select().from(S.draftVersions).where(eq(S.draftVersions.draftId, probe.draft.id));
    await db.insert(S.interactions).values({ accountId, channel: "email", direction: "outbound", occurredAt: now, body: v.text });
    const again = await generateDraft(db, { contactId, channel: "email", angle: "erp", now });
    if (again.status !== "ok") throw new Error("expected ok");
    expect(again.quality.retried).toBe(true);
    expect(again.quality.unique).toBe(true);
    expect(opening(again.draft.text)).not.toBe(opening(v.text));
  });

  it("returns needs_research when nothing is known", async () => {
    const r = await generateDraft(db, { contactId: bareContactId, now });
    expect(r.status).toBe("needs_research");
  });

  it("restore puts an earlier version back; editing re-runs the gate", async () => {
    const [first] = await db.select().from(S.draftVersions).where(eq(S.draftVersions.draftId, draftId)).orderBy(S.draftVersions.n);
    const restored = await updateDraft(db, draftId, { restoreVersionId: first.id });
    expect(restored?.text).toBe(first.text);
    const edited = await updateDraft(db, draftId, { text: "Hi Anna,\n\nJust checking in.\n\nBest" });
    expect(edited?.quality).toMatchObject({ clean: false, grounded: false });
  });
});

describe("markSent", () => {
  it("creates an interaction, a fingerprint, account memory and a follow-up key date", async () => {
    const r = await generateDraft(db, { contactId, now });
    if (r.status !== "ok") throw new Error("expected ok");
    const sentAt = new Date("2026-12-18T11:00:00Z");
    const out = await markSent(db, r.draft.id, { followUp: { date: "2027-01-04" }, now: sentAt });

    expect(out.draft.status).toBe("sent");
    expect(out.interaction).toMatchObject({ accountId, channel: "email", direction: "outbound", category: "follow_up" });
    expect(out.interaction.body).not.toContain("[STUB");
    const ic = await db.select().from(S.interactionContacts).where(eq(S.interactionContacts.interactionId, out.interaction.id));
    expect(ic).toEqual([expect.objectContaining({ contactId, role: "to" })]);

    const [fp] = await db.select().from(S.messageFingerprints).where(eq(S.messageFingerprints.interactionId, out.interaction.id));
    expect(fp.phrases.length).toBeGreaterThan(0);
    expect(fp.angle).toBe(r.draft.angle);

    expect(out.keyDate).toMatchObject({ date: "2027-01-04", contactId, sourceInteractionId: out.interaction.id, status: "open" });
    const [acc] = await db.select().from(S.accounts).where(eq(S.accounts.id, accountId));
    expect(acc.lastTouchAt?.toISOString()).toBe(sentAt.toISOString());

    // The fingerprint now feeds doNotRepeat for the next draft.
    const a = await assembleDraftInput(db, { contactId, now });
    expect(a.input.doNotRepeat).toContain(fp.phrases[0]);

    await expect(markSent(db, r.draft.id)).rejects.toBeInstanceOf(HttpError);
  });

  it("groups drafts into needs review, ready and sent", async () => {
    const r = await generateDraft(db, { contactId, now });
    if (r.status !== "ok") throw new Error("expected ok");
    await updateDraft(db, r.draft.id, { ready: true });
    const g = await listDrafts(db);
    expect(g.ready.map((x) => x.id)).toContain(r.draft.id);
    expect(g.sent.length).toBe(1);
    expect(g.needsReview.length).toBeGreaterThan(0);
    expect(g.ready[0].contactName).toBe("Anna Testinen");
  });

  it("compose context lists drivers, facts with sources and colleagues", async () => {
    const ctx = await loadComposeContext(db, contactId, now);
    expect(ctx?.drivers[0]).toMatchObject({ name: "Germany e-invoicing", countries: ["DE"], date: "2027-01-01" });
    expect(ctx?.drivers[0].whyNow).toMatch(/^Germany e-invoicing in \d+ (days|months)/);
    expect(ctx?.facts[0].source).toBe("import");
    expect(ctx?.me?.email).toBe("seller@gtmx.example");
    // No saved profile: voice profile is the fallback (follow-up rhythm, zone, name from the "me" teammate).
    expect(ctx?.sender).toEqual({ name: "Test Seller", timeZone: "Europe/London", followUpDays: 5, language: "en" });
  });
});

describe("merged draft input (one path for drafts and intelligence)", () => {
  it("carries the learned style card, brief, recent angles, register, account, profile sender and gate fields", async () => {
    const [acc] = await db.insert(S.accounts).values({ name: "Rakenne Esimerkki Oyj", nameKey: nameKey("Rakenne Esimerkki Oyj"), industry: "Construction", hqCountry: "FI" }).returning();
    await db.insert(S.accountFacts).values({ accountId: acc.id, claim: "Runs Microsoft Dynamics in all entities.", source: "import" });
    const [c] = await db.insert(S.contacts).values({ accountId: acc.id, fullName: "Eero Esimerkki", email: "eero@rakenne.example", language: "fi" }).returning();
    await db.insert(S.interactions).values({ accountId: acc.id, channel: "email", direction: "inbound", occurredAt: new Date("2026-12-01"), body: "Kiitos, voisitko lähettää sinun materiaalit? Sopisiko sulle tiistai?" });
    await db.insert(S.drafts).values({ accountId: acc.id, contactId: c.id, channel: "email", language: "fi", angle: "erp", subject: "ERP-hanke", text: "x", status: "sent" });
    await db.insert(S.researchBriefs).values({ accountId: acc.id, text: "- Dynamics in all entities", staleAfter: new Date("2027-06-01") });
    await db.update(S.voiceProfiles).set({ styleCard: "- Learned card: short sentences" });
    await db.insert(S.appSettings).values({ key: "profile", value: { name: "Hugo Example", defaultLanguage: "fi", timeZone: "Europe/Helsinki", emailSignature: "" } });
    try {
      const a = await assembleDraftInput(db, { contactId: c.id, now });
      expect(a.input.styleCard).toBe("- Learned card: short sentences");
      expect(a.input.researchBrief).toContain("Dynamics");
      expect(a.input.recentAngles).toEqual(["erp"]);
      expect(a.input.formality).toBe("informal");
      expect(a.input.account).toEqual({ name: "Rakenne Esimerkki Oyj", industry: "Construction", country: "FI" });
      expect(a.input.accountName).toBe("Rakenne Esimerkki");
      expect(a.input.senderName).toBe("Hugo");
      expect(a.input.language).toBe("fi");
      expect(a.input.doNotRepeat).toContain("ERP-hanke");
      expect(a.input.pastInteractions?.length).toBe(1);
      expect(a.input.products[0].proofPoints?.length).toBeGreaterThan(0);

      // Without a learned card, the hand-written rules are the fallback.
      await db.update(S.voiceProfiles).set({ styleCard: null });
      const b = await assembleDraftInput(db, { contactId: c.id, now });
      expect(b.input.styleCard).toContain("Lead with the point");
    } finally {
      await db.update(S.voiceProfiles).set({ styleCard: null });
      await db.delete(S.appSettings).where(eq(S.appSettings.key, "profile"));
    }
  });
});
