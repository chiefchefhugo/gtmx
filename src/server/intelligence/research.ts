import { and, desc, eq, gt, gte, isNull, or } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { getAi, type Ai } from "../integrations/ai";

/**
 * Research brief generator. Public sources only, no LinkedIn:
 *  - PRH / YTJ open data API (Finnish trade register), licence CC BY 4.0:
 *    "Source: Finnish Patent and Registration Office (PRH), YTJ open data".
 *  - GLEIF API (LEI records + level 2 relationships), licence CC0:
 *    direct children -> subsidiary countries -> account_locations suggestions.
 * Facts land in account_facts with source URL and date; the brief in research_briefs.
 * `fetch` is injectable so tests run offline against fixtures.
 */

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export const PRH_BASE = "https://avoindata.prh.fi/opendata-ytj-api/v3";
export const GLEIF_BASE = "https://api.gleif.org/api/v1";
export const PRH_CREDIT = "Registry data: Finnish Patent and Registration Office (PRH), YTJ open data, CC BY 4.0.";
const FACT_TTL_DAYS = 180;
const BRIEF_TTL_DAYS = 30;
const TIMEOUT_MS = 15_000;

/** Country -> names of the active, upcoming or ongoing business drivers scoped to it (from the drivers table). */
export type DriverCountries = Map<string, string[]>;

export async function loadDriverCountries(db: Db, now = new Date()): Promise<DriverCountries> {
  const today = now.toISOString().slice(0, 10);
  const rows = await db
    .select({ name: S.drivers.name, countries: S.drivers.countries })
    .from(S.drivers)
    .where(and(eq(S.drivers.active, true), or(isNull(S.drivers.date), gte(S.drivers.date, today))));
  const m: DriverCountries = new Map();
  for (const r of rows) for (const c of r.countries) m.set(c, [...new Set([...(m.get(c) ?? []), r.name])]);
  return m;
}

export type ResearchFact = { claim: string; category: string; sourceUrl: string; confidence: number };
export type LocationSuggestion = { country: string; entityName: string; lei: string; type: "subsidiary"; source: "gleif" };

/** Finnish Business ID (Y-tunnus) with check digit. */
export function isValidBusinessId(id: string): boolean {
  const m = /^(\d{7})-(\d)$/.exec(id.trim());
  if (!m) return false;
  const w = [7, 9, 10, 5, 8, 4, 2];
  const r = m[1].split("").reduce((s, d, i) => s + Number(d) * w[i], 0) % 11;
  if (r === 1) return false;
  return (r === 0 ? 0 : 11 - r) === Number(m[2]);
}

async function getJson(fetchFn: FetchLike, url: string): Promise<unknown | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchFn(url, { headers: { accept: "application/json, application/vnd.api+json" }, signal: ctrl.signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`${new URL(url).host} returned ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

// ---------------------------------------------------------------- PRH / YTJ

const langDesc = z.object({ languageCode: z.string().optional(), description: z.string().optional() }).loose();
const prhCompany = z
  .object({
    businessId: z.object({ value: z.string(), registrationDate: z.string().nullish() }).loose(),
    names: z.array(z.object({ name: z.string(), type: z.string().optional(), endDate: z.string().nullish() }).loose()).default([]),
    mainBusinessLine: z.object({ type: z.string().optional(), descriptions: z.array(langDesc).default([]) }).loose().nullish(),
    website: z.object({ url: z.string().nullish() }).loose().nullish(),
    companyForms: z.array(z.object({ type: z.string().optional(), descriptions: z.array(langDesc).default([]), endDate: z.string().nullish() }).loose()).default([]),
    addresses: z
      .array(z.object({ type: z.number().optional(), postOffices: z.array(z.object({ city: z.string(), languageCode: z.string().optional() }).loose()).default([]) }).loose())
      .default([]),
    registrationDate: z.string().nullish(),
    status: z.string().nullish(),
  })
  .loose();
const prhResponse = z.object({ companies: z.array(prhCompany).default([]) }).loose();

/** Prefer English (3), then Finnish (1). */
const pick = (ds: z.infer<typeof langDesc>[]) => (ds.find((d) => d.languageCode === "3") ?? ds.find((d) => d.languageCode === "1") ?? ds[0])?.description;

export async function fetchPrhFacts(businessId: string, fetchFn: FetchLike): Promise<{ facts: ResearchFact[]; name?: string }> {
  const url = `${PRH_BASE}/companies?businessId=${encodeURIComponent(businessId)}`;
  const raw = await getJson(fetchFn, url);
  if (!raw) return { facts: [] };
  const parsed = prhResponse.safeParse(raw);
  if (!parsed.success) throw new Error("Unexpected PRH response shape");
  const c = parsed.data.companies.find((x) => x.businessId.value === businessId);
  if (!c) return { facts: [] };
  const name = c.names.find((n) => !n.endDate && (n.type === "1" || !n.type))?.name ?? c.names[0]?.name;
  const facts: ResearchFact[] = [];
  const f = (claim: string, category = "registry") => facts.push({ claim, category, sourceUrl: url, confidence: 0.95 });
  const form = c.companyForms.find((x) => !x.endDate);
  const formText = form ? pick(form.descriptions) : undefined;
  const reg = c.businessId.registrationDate ?? c.registrationDate;
  if (name) f(`${name} is registered in the Finnish trade register${formText ? ` as a ${formText.toLowerCase()}` : ""} (Business ID ${businessId})${reg ? `, registered ${reg}` : ""}.`);
  const line = c.mainBusinessLine ? pick(c.mainBusinessLine.descriptions) : undefined;
  if (line) f(`Main line of business (TOL ${c.mainBusinessLine?.type ?? "n/a"}): ${line}.`, "industry");
  const city = c.addresses[0]?.postOffices.find((p) => p.languageCode === "1")?.city ?? c.addresses[0]?.postOffices[0]?.city;
  if (city) f(`Registered address is in ${city[0]}${city.slice(1).toLowerCase()}, Finland.`);
  if (c.website?.url) f(`Website listed in the trade register: ${c.website.url}.`);
  return { facts, name };
}

// ---------------------------------------------------------------- GLEIF

const gleifRecord = z
  .object({
    id: z.string(),
    attributes: z
      .object({
        lei: z.string(),
        entity: z
          .object({
            legalName: z.object({ name: z.string() }).loose(),
            legalAddress: z.object({ country: z.string() }).loose(),
            headquartersAddress: z.object({ country: z.string() }).loose().optional(),
            registeredAs: z.string().nullish(),
            status: z.string().optional(),
          })
          .loose(),
      })
      .loose(),
  })
  .loose();
const gleifList = z.object({ data: z.array(gleifRecord).default([]), meta: z.object({ pagination: z.object({ total: z.number() }).loose().optional() }).loose().optional() }).loose();
const gleifOne = z.object({ data: gleifRecord }).loose();

export async function fetchGleif(
  q: { lei?: string | null; businessId?: string | null },
  fetchFn: FetchLike,
  driverCountries: DriverCountries = new Map(),
): Promise<{ lei: string | null; parentLei: string | null; facts: ResearchFact[]; locations: LocationSuggestion[] }> {
  let lei = q.lei ?? null;
  if (!lei && q.businessId) {
    const url = `${GLEIF_BASE}/lei-records?filter[entity.registeredAs]=${encodeURIComponent(q.businessId)}&filter[entity.legalAddress.country]=FI`;
    const list = gleifList.safeParse(await getJson(fetchFn, url));
    lei = list.success ? (list.data.data[0]?.attributes.lei ?? null) : null;
  }
  if (!lei) return { lei: null, parentLei: null, facts: [], locations: [] };

  const facts: ResearchFact[] = [];
  const childrenUrl = `${GLEIF_BASE}/lei-records/${lei}/direct-children?page[size]=200`;
  const children = gleifList.safeParse(await getJson(fetchFn, childrenUrl));
  const kids = children.success ? children.data.data : [];
  const locations: LocationSuggestion[] = kids
    .map((k) => ({
      country: k.attributes.entity.legalAddress.country.toUpperCase(),
      entityName: k.attributes.entity.legalName.name,
      lei: k.attributes.lei,
      type: "subsidiary" as const,
      source: "gleif" as const,
    }))
    .filter((l) => /^[A-Z]{2}$/.test(l.country));
  if (locations.length) {
    const countries = [...new Set(locations.map((l) => l.country))].sort();
    facts.push({
      claim: `GLEIF lists ${locations.length} directly consolidated subsidiar${locations.length === 1 ? "y" : "ies"} in ${countries.length} countr${countries.length === 1 ? "y" : "ies"}: ${countries.join(", ")}.`,
      category: "subsidiaries",
      sourceUrl: childrenUrl,
      confidence: 0.9,
    });
    const hit = countries.filter((c) => driverCountries.has(c));
    if (hit.length) {
      facts.push({
        claim: `Has subsidiaries where business drivers apply: ${hit.map((c) => `${c} (${driverCountries.get(c)!.slice(0, 2).join(", ")})`).join(", ")}; ${locations.filter((l) => driverCountries.has(l.country)).length} entities.`,
        category: "driver",
        sourceUrl: childrenUrl,
        confidence: 0.85,
      });
    }
  }

  let parentLei: string | null = null;
  const parentUrl = `${GLEIF_BASE}/lei-records/${lei}/ultimate-parent`;
  const parent = gleifOne.safeParse(await getJson(fetchFn, parentUrl).catch(() => null));
  if (parent.success && parent.data.data.attributes.lei !== lei) {
    parentLei = parent.data.data.attributes.lei;
    const p = parent.data.data.attributes.entity;
    facts.push({ claim: `Ultimate parent per GLEIF: ${p.legalName.name} (${p.legalAddress.country}).`, category: "group", sourceUrl: parentUrl, confidence: 0.9 });
  }
  return { lei, parentLei, facts, locations };
}

// ---------------------------------------------------------------- storage + brief

/** Insert facts not already stored for the account (same claim). Returns the new rows' ids. */
export async function storeFacts(db: Db, accountId: string, facts: ResearchFact[], now = new Date()): Promise<string[]> {
  if (!facts.length) return [];
  const existing = await db.select({ claim: S.accountFacts.claim }).from(S.accountFacts).where(eq(S.accountFacts.accountId, accountId));
  const have = new Set(existing.map((e) => e.claim));
  const fresh = facts.filter((f) => !have.has(f.claim));
  if (!fresh.length) return [];
  const rows = await db
    .insert(S.accountFacts)
    .values(
      fresh.map((f) => ({
        accountId,
        claim: f.claim,
        category: f.category,
        source: "registry" as const,
        sourceUrl: f.sourceUrl,
        confidence: f.confidence,
        foundAt: now,
        expiresAt: new Date(now.getTime() + FACT_TTL_DAYS * 86_400_000),
      })),
    )
    .returning({ id: S.accountFacts.id });
  return rows.map((r) => r.id);
}

/** Adds GLEIF subsidiary countries to account_locations (skips existing country+type). Call after the user accepts. */
export async function applyLocationSuggestions(db: Db, accountId: string, suggestions: LocationSuggestion[]): Promise<number> {
  const byCountry = new Map<string, LocationSuggestion>();
  for (const s of suggestions) if (!byCountry.has(s.country)) byCountry.set(s.country, s);
  if (!byCountry.size) return 0;
  const rows = await db
    .insert(S.accountLocations)
    .values([...byCountry.values()].map((s) => ({ accountId, country: s.country, entityName: s.entityName, type: s.type, source: s.source })))
    .onConflictDoNothing()
    .returning({ id: S.accountLocations.id });
  return rows.length;
}

export function deterministicBrief(facts: { id: string; claim: string; category?: string | null }[]): { text: string; pitchAngle: string; factIds: string[] } | null {
  if (facts.length < 2) return null;
  const order = ["driver", "mandate", "subsidiaries", "group", "industry", "registry"];
  const sorted = [...facts].sort((a, b) => (order.indexOf(a.category ?? "") + 1 || 99) - (order.indexOf(b.category ?? "") + 1 || 99)).slice(0, 6);
  const driver = sorted.find((f) => f.category === "driver" || f.category === "mandate");
  return {
    text: sorted.map((f) => `- ${f.claim}`).join("\n"),
    pitchAngle: driver ? `Why now: ${driver.claim}` : `Start from the registry facts; no business driver found for its countries yet.`,
    factIds: sorted.map((f) => f.id),
  };
}

export type ResearchResult =
  | {
      status: "ok";
      factsAdded: number;
      locationSuggestions: LocationSuggestion[];
      briefId: string;
      brief: { text: string; pitchAngle: string; model: string };
      errors: string[];
    }
  | { status: "needs_research"; factsAdded: number; locationSuggestions: LocationSuggestion[]; missing: string[]; errors: string[] };

/**
 * Fetch public facts for an account, store them, and write a research brief.
 * Sources that fail are reported in `errors`; the brief uses whatever facts exist.
 */
export async function runResearch(db: Db, accountId: string, opts: { fetch?: FetchLike; ai?: Ai; now?: Date } = {}): Promise<ResearchResult> {
  const fetchFn = opts.fetch ?? (globalThis.fetch as FetchLike);
  const now = opts.now ?? new Date();
  const [acc] = await db.select().from(S.accounts).where(eq(S.accounts.id, accountId));
  if (!acc) throw new Error("Account not found");
  const errors: string[] = [];
  const collected: ResearchFact[] = [];
  let usedPrh = false;

  const bid = acc.businessId?.trim();
  if (bid && isValidBusinessId(bid)) {
    try {
      const prh = await fetchPrhFacts(bid, fetchFn);
      collected.push(...prh.facts);
      usedPrh = prh.facts.length > 0;
    } catch (e) {
      errors.push(`PRH: ${(e as Error).message}`);
    }
  } else if (bid) errors.push(`Business ID "${bid}" is not a valid Y-tunnus`);

  let locationSuggestions: LocationSuggestion[] = [];
  if (acc.lei || (bid && isValidBusinessId(bid))) {
    try {
      const g = await fetchGleif({ lei: acc.lei, businessId: bid }, fetchFn, await loadDriverCountries(db, now));
      collected.push(...g.facts);
      locationSuggestions = g.locations;
      if ((g.lei && !acc.lei) || (g.parentLei && !acc.parentLei)) {
        await db
          .update(S.accounts)
          .set({ lei: acc.lei ?? g.lei, parentLei: acc.parentLei ?? g.parentLei })
          .where(eq(S.accounts.id, accountId));
      }
    } catch (e) {
      errors.push(`GLEIF: ${(e as Error).message}`);
    }
  }

  const added = await storeFacts(db, accountId, collected, now);
  const facts = await db
    .select()
    .from(S.accountFacts)
    .where(and(eq(S.accountFacts.accountId, accountId), or(isNull(S.accountFacts.expiresAt), gt(S.accountFacts.expiresAt, now))))
    .orderBy(desc(S.accountFacts.foundAt))
    .limit(30);
  const products = await db.select({ name: S.products.name, oneLiner: S.products.oneLiner }).from(S.products).limit(5);

  let text: string | null = null;
  let pitchAngle = "";
  let model = "heuristic";
  let usedIds: string[] = [];
  const ai = opts.ai ?? getAi(db);
  const out = await ai
    .researchBrief({
      accountId,
      accountName: acc.name,
      country: acc.hqCountry,
      facts: facts.map((f) => ({ id: f.id, claim: f.claim, sourceUrl: f.sourceUrl, foundAt: f.foundAt.toISOString() })),
      products,
    })
    .catch((e) => {
      errors.push(`Brief model: ${(e as Error).name}`);
      return null;
    });
  if (out?.status === "needs_research") return { status: "needs_research", factsAdded: added.length, locationSuggestions, missing: out.missing, errors };
  if (out?.status === "ok") {
    text = out.text;
    pitchAngle = out.pitchAngle;
    model = out.model;
    usedIds = out.factIds;
  } else {
    const d = deterministicBrief(facts);
    if (!d) {
      return {
        status: "needs_research",
        factsAdded: added.length,
        locationSuggestions,
        missing: [bid ? "More public facts (news, ERP, finance team)" : "Finnish Business ID (Y-tunnus) to fetch registry data", "Subsidiary countries"],
        errors,
      };
    }
    ({ text, pitchAngle, factIds: usedIds } = d);
  }

  const used = facts.filter((f) => usedIds.includes(f.id));
  const citations: S.Citation[] = [];
  for (const f of used) if (f.sourceUrl && !citations.some((c) => c.url === f.sourceUrl)) citations.push({ title: citationTitle(f.sourceUrl), url: f.sourceUrl, quote: f.claim });
  const credit = usedPrh || used.some((f) => f.sourceUrl?.startsWith(PRH_BASE)) ? `\n\n${PRH_CREDIT}` : "";
  const [brief] = await db
    .insert(S.researchBriefs)
    .values({
      accountId,
      text: `${text}${credit}`,
      pitchAngle,
      citations,
      model,
      generatedAt: now,
      staleAfter: new Date(now.getTime() + BRIEF_TTL_DAYS * 86_400_000),
    })
    .returning({ id: S.researchBriefs.id });
  return { status: "ok", factsAdded: added.length, locationSuggestions, briefId: brief.id, brief: { text: `${text}${credit}`, pitchAngle, model }, errors };
}

function citationTitle(url: string): string {
  if (url.startsWith(PRH_BASE)) return "PRH / YTJ open data (CC BY 4.0)";
  if (url.startsWith(GLEIF_BASE)) return "GLEIF LEI data (CC0)";
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
