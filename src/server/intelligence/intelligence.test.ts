import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { installPreset } from "../drivers/store";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { getAi } from "../integrations/ai";
import { stubAi } from "../integrations/ai/stub";
import type { AiProvider } from "../integrations/ai/types";
import { extractKeyDates } from "./dates";
import { mergeDates, updateAccountMemory } from "./memory";
import { applyLocationSuggestions, isValidBusinessId, PRH_CREDIT, runResearch, type FetchLike } from "./research";
import { computeStyleStats, greetingOf, renderStyleCard, signOffOf, updateStyleCard } from "./style";
import { assembleDraftInput } from "../drafting/assemble";
import { HttpError } from "../http";

const REF = new Date("2026-12-18T09:00:00Z");
let db: Db;
let accountId: string;

beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
  const [me] = await db.insert(S.teammates).values({ name: "Test User", email: "test.user@gtmx.example", isMe: true }).returning();
  await db.insert(S.voiceProfiles).values({ teammateId: me.id });
  const [a] = await db.insert(S.accounts).values({ name: "Esimerkki Teollisuus Oyj", nameKey: "esimerkki", businessId: "1234567-1", hqCountry: "FI" }).returning();
  accountId = a.id;
});

// ---------------------------------------------------------------- dates
describe("key date extraction", () => {
  const d = (t: string) => extractKeyDates(t, REF).map((x) => x.date);
  it("reads English month, quarter, season and explicit dates", () => {
    expect(extractKeyDates("Please come back in January 2027.", REF)).toEqual([{ date: "2027-01-15", phrase: "January 2027" }]);
    expect(d("Let's revisit after the summer")).toEqual(["2027-08-15"]);
    expect(d("Budget opens in Q2")).toEqual(["2027-04-01"]);
    expect(d("Maybe Q4 2027")).toEqual(["2027-10-01"]);
    expect(d("I'm back on 7 January")).toEqual(["2027-01-07"]);
    expect(d("early March works")).toEqual(["2027-03-05"]);
    expect(d("after Christmas")).toEqual(["2027-01-07"]);
    expect(d("in two weeks")).toEqual(["2027-01-01"]);
  });
  it("reads Finnish phrases", () => {
    expect(d("Palataan asiaan tammikuussa 2027.")).toEqual(["2027-01-15"]);
    expect(d("Ollaan yhteydessä maaliskuun lopussa")).toEqual(["2027-03-25"]);
    expect(d("kesän jälkeen")).toEqual(["2027-08-15"]);
    expect(d("syksyllä")).toEqual(["2027-09-15"]);
    expect(d("Olen lomalla 7.1.2027 asti")).toEqual(["2027-01-07"]);
    expect(d("ensi vuonna")).toEqual(["2027-01-15"]);
  });
  it("ignores look-alikes", () => {
    expect(d("you may want to check")).toEqual([]);
    expect(d("Jan from finance says hi")).toEqual([]);
    expect(d("prices fall every year")).toEqual([]);
  });
  it("merges classifier and extracted dates, future only, one per date", () => {
    const merged = mergeDates([{ date: "2027-01-15", phrase: "January" }, { date: "2026-01-01", phrase: "old" }], "back in January, or Q2", REF);
    expect(merged).toEqual([
      { date: "2027-01-15", phrase: "January" },
      { date: "2027-04-01", phrase: "Q2" },
    ]);
  });
});

// ---------------------------------------------------------------- memory
describe("memory updater", () => {
  it("appends memory and records the earliest reconnect date once", async () => {
    const [i] = await db
      .insert(S.interactions)
      .values({ accountId, channel: "email", direction: "inbound", occurredAt: REF, body: "Not now. Try us after the summer, or in Q2 at the earliest." })
      .returning();
    const u = {
      accountId,
      contactId: null,
      interactionId: i.id,
      direction: "inbound" as const,
      category: "not_now",
      summary: "Asks to reconnect later",
      who: "Aino Example",
      occurredAt: REF,
      body: i.body,
    };
    const r = await updateAccountMemory(db, u);
    expect(r.dates.map((x) => x.date)).toEqual(["2027-08-15", "2027-04-01"]);
    const [kd] = await db.select().from(S.keyDates).where(eq(S.keyDates.id, r.keyDateId!));
    expect(kd).toMatchObject({ date: "2027-04-01", reason: "Asked to reconnect (“Q2”)" });
    // A second run appends memory (append-only) but does not duplicate the key date.
    const r2 = await updateAccountMemory(db, u);
    expect(r2.keyDateId).toBe(r.keyDateId);
    const mem = await db.select().from(S.accountMemory).where(eq(S.accountMemory.sourceInteractionId, i.id));
    expect(mem).toHaveLength(2);
    expect(mem[0].entry).toBe("2026-12-18 Reply from Aino Example [not_now]: Asks to reconnect later");
  });

  it("does not set key dates for outbound mail", async () => {
    const [i] = await db.insert(S.interactions).values({ accountId, channel: "email", direction: "outbound", occurredAt: REF, body: "Shall we talk in January?" }).returning();
    const r = await updateAccountMemory(db, { accountId, contactId: null, interactionId: i.id, direction: "outbound", category: "follow_up", summary: "s", who: "x", occurredAt: REF, body: i.body });
    expect(r.keyDateId).toBeNull();
  });
});

// ---------------------------------------------------------------- style
const SENT = [
  "Hi Mikko,\n\nYour German entities fall under the 2027 rules. We help groups like yours go live in 8 weeks.\n\nWould a 20-minute call next week work?\n\nBest regards\nTest",
  "Hi Laura,\n\nPoland's KSeF starts in February. We help groups like yours connect without an ERP project.\n\nOpen to a short call on Tuesday?\n\nBest regards\nTest",
  "Hi Jussi,\n\nBelgium moves to Peppol in 2026. We help groups like yours with one integration for all countries.\n\nWorth a call?\n\nBest regards",
  "Hei Anna,\n\nSaksan e-laskuvelvoite koskee teidän tytäryhtiöitänne vuonna 2027. Voisimmeko sopia lyhyen puhelun? Sopisiko teille tiistai?\n\nYstävällisin terveisin\nTest",
];

describe("style card heuristic", () => {
  it("finds greeting and sign-off habits without names", () => {
    expect(greetingOf(SENT[0])).toBe("Hi [name],");
    expect(greetingOf("Hello all,\nText")).toBe("Hello all,");
    expect(signOffOf(SENT[0])).toBe("Best regards");
    expect(signOffOf(SENT[3])).toBe("Ystävällisin terveisin");
  });

  it("computes length, register and overused phrases", () => {
    const s = computeStyleStats(SENT.map((body) => ({ subject: "s", body })));
    expect(s.sampleSize).toBe(4);
    expect(s.greetings[0]).toEqual({ text: "Hi [name],", count: 3 });
    expect(s.signOffs[0]).toEqual({ text: "Best regards", count: 3 });
    expect(s.formality).toBe("formal");
    expect(s.finnishRegister).toBe("te");
    expect(s.languages).toEqual({ en: 3, fi: 1 });
    expect(s.overusedPhrases.map((p) => p.text)).toContain("groups like yours");
    expect(s.medianWords).toBeGreaterThan(10);
    expect(s.medianWords).toBeLessThan(30);
    const card = renderStyleCard(s);
    expect(card).toContain('"Hi [name],"');
    expect(card).toContain("groups like yours");
    expect(card).toContain("uses te (formal)");
    expect(card).toContain("provisional");
    expect(card).not.toMatch(/Mikko|Laura|Jussi|Anna/);
  });

  it("detects sinä and informal English", () => {
    const s = computeStyleStats([
      { subject: "", body: "Moi Ville,\n\nSopisiko sulle puhelu? Voisitko kertoa, mitä järjestelmää käytätte?\n\nT. Test" },
      { subject: "", body: "Hey Sam,\n\nLet's talk, it's quick.\n\nCheers" },
    ]);
    expect(s.finnishRegister).toBe("sina");
    expect(s.formality).toBe("informal");
  });

  it("builds and stores the card from sent mail (heuristic in stub mode)", async () => {
    let n = 0;
    for (const body of SENT) {
      await db.insert(S.interactions).values({ accountId, channel: "email", direction: "outbound", occurredAt: new Date(REF.getTime() - ++n * 86_400_000), subject: "s", body });
    }
    const r = await updateStyleCard(db, { ai: getAi(db, { provider: stubAi }), now: REF });
    expect(r).toMatchObject({ source: "heuristic", stored: true });
    const [p] = await db.select().from(S.voiceProfiles);
    expect(p.styleCard).toBe(r.card);
    expect(p.styleCardUpdatedAt?.toISOString()).toBe(REF.toISOString());
    expect((p.styleStats as { sampleSize: number }).sampleSize).toBeGreaterThanOrEqual(4);
  });

  it("uses the model card when the provider has one", async () => {
    const p: AiProvider = { ...stubAi, mode: "anthropic", styleCard: async () => ({ card: "- Model card", model: "claude-sonnet-5-5" }) };
    const r = await updateStyleCard(db, { ai: getAi(db, { provider: p, budgetUsd: 100 }), now: REF });
    expect(r).toMatchObject({ source: "model", card: "- Model card" });
  });
});

// ---------------------------------------------------------------- research
const fixture = (name: string) => readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf8");

function fixtureFetch(): { fetch: FetchLike; urls: string[] } {
  const urls: string[] = [];
  const fetch: FetchLike = async (url) => {
    urls.push(url);
    const body = url.includes("avoindata.prh.fi")
      ? fixture("prh-company.json")
      : url.includes("filter[entity.registeredAs]")
        ? fixture("gleif-lookup.json")
        : url.includes("/direct-children")
          ? fixture("gleif-children.json")
          : null;
    return body ? new Response(body, { status: 200, headers: { "content-type": "application/json" } }) : new Response("{}", { status: 404 });
  };
  return { fetch, urls };
}

describe("research brief", () => {
  it("validates Finnish Business IDs", () => {
    expect(isValidBusinessId("1234567-1")).toBe(true);
    expect(isValidBusinessId("1234567-2")).toBe(false);
    expect(isValidBusinessId("123456-1")).toBe(false);
  });

  it("stores PRH and GLEIF facts with source URL and date, writes a credited brief, suggests locations", async () => {
    const { fetch, urls } = fixtureFetch();
    await installPreset(db, "eu-einvoicing");
    const r = await runResearch(db, accountId, { fetch, ai: getAi(db, { provider: stubAi }), now: REF });
    expect(urls.every((u) => !u.includes("linkedin"))).toBe(true);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.errors).toEqual([]);
    expect(r.factsAdded).toBe(6);
    const facts = await db.select().from(S.accountFacts).where(eq(S.accountFacts.accountId, accountId));
    expect(facts.every((f) => f.sourceUrl?.startsWith("https://") && f.source === "registry" && f.foundAt.getTime() === REF.getTime() && f.expiresAt)).toBe(true);
    const claims = facts.map((f) => f.claim).join("\n");
    expect(claims).toContain("Esimerkki Teollisuus Oyj is registered in the Finnish trade register as a public limited company (Business ID 1234567-1), registered 1998-03-02.");
    expect(claims).toContain("Manufacture of other general-purpose machinery");
    expect(claims).toContain("Helsinki");
    expect(claims).toContain("3 directly consolidated subsidiaries in 3 countries: DE, PL, SE");
    expect(claims).toContain("business drivers apply: DE (Germany e-invoicing), PL (Poland KSeF)");

    expect(r.locationSuggestions.map((l) => l.country)).toEqual(["DE", "PL", "SE"]);
    expect(r.brief.text).toContain(PRH_CREDIT);
    expect(r.brief.pitchAngle).toMatch(/^Why now/);
    const [b] = await db.select().from(S.researchBriefs).where(eq(S.researchBriefs.id, r.briefId));
    expect(b.citations.some((c) => c.title.includes("CC BY 4.0"))).toBe(true);
    expect(b.staleAfter!.getTime()).toBeGreaterThan(REF.getTime());
    const [acc] = await db.select().from(S.accounts).where(eq(S.accounts.id, accountId));
    expect(acc.lei).toBe("7437000000000000TEST");

    // Re-running does not duplicate facts; accepted suggestions become locations once.
    const again = await runResearch(db, accountId, { fetch, ai: getAi(db, { provider: stubAi }), now: REF });
    expect(again.factsAdded).toBe(0);
    expect(await applyLocationSuggestions(db, accountId, r.locationSuggestions)).toBe(3);
    expect(await applyLocationSuggestions(db, accountId, r.locationSuggestions)).toBe(0);
  });

  it("reports source failures and returns needs_research when facts are too thin", async () => {
    const [a] = await db.insert(S.accounts).values({ name: "Ohut Oy", nameKey: "ohut", businessId: "1234567-1" }).returning();
    const fetch: FetchLike = async () => new Response("down", { status: 503 });
    const r = await runResearch(db, a.id, { fetch, ai: getAi(db, { provider: stubAi }), now: REF });
    expect(r.status).toBe("needs_research");
    expect(r.errors.join(" ")).toMatch(/PRH: .*503/);
  });
});

// ---------------------------------------------------------------- draft context
describe("draft context", () => {
  it("assembles facts, memory, style card, brief and the formal register", async () => {
    const [c] = await db.insert(S.contacts).values({ accountId, fullName: "Aino Example", email: "aino@esimerkki.example", language: "fi" }).returning();
    const r = await assembleDraftInput(db, { contactId: c.id, channel: "email", now: REF });
    expect(r.input.language).toBe("fi");
    expect(r.input.formality).toBe("formal");
    expect(r.input.styleCard).toBe("- Model card");
    expect(r.input.facts.length).toBeGreaterThanOrEqual(6);
    expect(r.input.memory.length).toBeGreaterThan(0);
    expect(r.input.researchBrief).toContain(PRH_CREDIT);
    expect(r.input.account?.name).toBe("Esimerkki Teollisuus Oyj");
    await db.update(S.contacts).set({ doNotContact: true }).where(eq(S.contacts.id, c.id));
    await expect(assembleDraftInput(db, { contactId: c.id, channel: "email", now: REF })).rejects.toBeInstanceOf(HttpError);
  });
});
