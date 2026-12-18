/**
 * Fact catalogue for the simulated writer. Each entry knows its English claim (what the demo seed
 * stores), how to say it in English and in Finnish about "the account". Claims that match no entry
 * (real research later) fall back to the legacy English sentence, and in Finnish to a sentence built
 * only from what can be recognised (numbers, places, product names), never English fragments.
 */
import { findMonth, findPlace, quarterFi } from "./places";

export type FactParams = Record<string, string>;
export type FactDef = {
  key: string;
  /** English claim as stored, `{name}` marks a parameter. */
  claim: string;
  /** English sentence about {acc}. */
  en: string;
  /** Finnish sentence about "yhtiönne" (no account name, so nothing needs inflecting). */
  fi: string;
  /** Which angles this fact leads well. */
  angles: string[];
};

export const FACT_DEFS: FactDef[] = [
  { key: "registry", claim: "Registered in the Finnish trade register; employs {n} people according to the latest filing.", en: "{acc} is registered in the Finnish trade register and employs {n} people", fi: "Kaupparekisterin viimeisimmän ilmoituksen mukaan yhtiönne työllistää {n} henkilöä", angles: ["peer_proof"] },
  { key: "erp_job", claim: "Careers page lists ERP roles mentioning {erp}.", en: "{acc}'s careers page lists ERP roles that mention {erp}", fi: "Urasivullanne on haussa ERP-tehtäviä, joissa mainitaan {erp}", angles: ["erp"] },
  { key: "acquisition", claim: "Announced an acquisition of a {c} distributor earlier this year.", en: "{acc} announced earlier this year that it is acquiring a distributor in {c}", fi: "Yhtiönne ilmoitti tänä vuonna ostavansa jakelijan {c:ela}", angles: ["driver", "peer_proof"] },
  { key: "subsidiary", claim: "Has a subsidiary in {c}, where an e-invoicing mandate takes effect in the next 24 months.", en: "{acc} has a subsidiary in {c}, where an e-invoicing mandate takes effect within 24 months", fi: "Teillä on tytäryhtiö {c:ine}, jossa verkkolaskuvelvoite astuu voimaan 24 kuukauden kuluessa", angles: ["driver"] },
  { key: "annual_report", claim: "Published its {year} annual report with a stated focus on finance process automation.", en: "{acc} published its {year} annual report with a stated focus on finance process automation", fi: "Vuoden {year} vuosikertomuksessanne talousprosessien automatisointi on nostettu yhdeksi painopisteeksi", angles: ["ap_pain", "peer_proof"] },
  { key: "annual_report_legacy", claim: "Published its annual report with a stated focus on finance process automation.", en: "{acc} published an annual report with a stated focus on finance process automation", fi: "Vuosikertomuksessanne talousprosessien automatisointi on nostettu yhdeksi painopisteeksi", angles: ["ap_pain", "peer_proof"] },
  { key: "erp_run", claim: "Runs {erp} in the main entity per the customer list provided.", en: "{acc} runs {erp} in its main entity", fi: "Pääyhtiönne ERP-järjestelmä on {erp}", angles: ["erp"] },
  { key: "ssc", claim: "Opened a shared service centre in {city} in {month} {year}, consolidating payables for {k} entities.", en: "{acc} opened a shared service centre in {city} in {month} {year} and moved payables for {k} entities into it", fi: "Yhtiönne avasi {month:ine} {year} talouspalvelukeskuksen {city:ill}, jonne keskitettiin {k} yhtiön ostoreskontra", angles: ["ap_pain", "driver"] },
  { key: "erp_migration", claim: "Announced a move from {old} to {new}, with go-live planned for {q} {year}.", en: "{acc} plans to move from {old} to {new}, with go-live planned for {q} {year}", fi: "Yhtiönne on ilmoittanut siirtyvänsä järjestelmästä {old} järjestelmään {new}, ja käyttöönotto on suunniteltu vuoden {year} {q:ill} neljännekselle", angles: ["erp"] },
  { key: "new_cfo", claim: "Appointed a new CFO in {month} {year}.", en: "{acc} appointed a new CFO in {month} {year}", fi: "Yhtiönne nimitti {month:ine} {year} uuden talousjohtajan", angles: ["peer_proof", "driver"] },
  { key: "new_ssc_head", claim: "Appointed a new head of shared services in {month} {year}.", en: "{acc} appointed a new head of shared services in {month} {year}", fi: "Yhtiönne nimitti {month:ine} {year} uuden talouspalveluiden johtajan", angles: ["peer_proof", "ap_pain"] },
  { key: "hiring_ap", claim: "Is hiring {k} accounts payable specialists in {city}, according to its open job ads.", en: "{acc} is hiring {k} accounts payable specialists in {city}, according to its open job ads", fi: "Yhtiönne hakee avoimissa työpaikkailmoituksissa {city:ine} {k} ostoreskontra-asiantuntijaa", angles: ["ap_pain"] },
  { key: "growth", claim: "Reported {pct}% revenue growth in its latest annual report.", en: "{acc} reported {pct}% revenue growth in its latest annual report", fi: "Yhtiönne liikevaihto kasvoi viimeisimmän vuosikertomuksen mukaan {pct} prosenttia", angles: ["peer_proof", "ap_pain"] },
  { key: "countries_invoiced", claim: "Invoices customers in {k} countries, according to its annual report.", en: "{acc} invoices customers in {k} countries", fi: "Yhtiönne laskuttaa asiakkaita {k} maassa", angles: ["driver", "peer_proof"] },
  { key: "peppol_terms", claim: "Requires Peppol e-invoices from its suppliers in terms published in {month} {year}.", en: "{acc} has required Peppol e-invoices from suppliers since its terms of {month} {year}", fi: "Yhtiönne {month:gen} {year} toimittajaehdoissa edellytetään Peppol-verkkolaskuja", angles: ["driver", "peer_proof"] },
  { key: "expansion", claim: "Opened a new {kind} in {city} in {month} {year}.", en: "{acc} opened a new {kind} in {city} in {month} {year}", fi: "Yhtiönne avasi {month:ine} {year} uuden {kind:acc} {city:ill}", angles: ["driver", "peer_proof"] },
  { key: "funding", claim: "Secured EUR {m}m of growth financing in {month} {year}.", en: "{acc} secured EUR {m}m of growth financing in {month} {year}", fi: "Yhtiönne sai {month:ine} {year} kasvurahoitusta {m} miljoonaa euroa", angles: ["peer_proof", "driver"] },
  { key: "invoice_volume", claim: "Processes roughly {k},000 supplier invoices a month, according to its finance director.", en: "{acc} processes roughly {k},000 supplier invoices a month, according to its finance director", fi: "Talousjohtajanne mukaan yhtiönne käsittelee noin {k} 000 toimittajalaskua kuukaudessa", angles: ["ap_pain"] },
];

const KIND_FI: Record<string, string> = { "distribution centre": "jakelukeskuksen", factory: "tehtaan", office: "toimiston" };

const esc = (s: string) => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
const COMPILED = FACT_DEFS.map((d) => ({
  d,
  re: new RegExp(`^${esc(d.claim).replace(/\{(\w+)\}/g, (_, n) => `(?<${n}>[^,;]+?)`)}$`),
}));

/** Build the stored English claim for a definition (used by the demo seed). */
export function makeClaim(key: string, p: FactParams): string {
  const d = FACT_DEFS.find((x) => x.key === key);
  if (!d) throw new Error(`Unknown fact ${key}`);
  return d.claim.replace(/\{(\w+)\}/g, (_, n) => p[n] ?? "");
}

export function parseClaim(claim: string): { def: FactDef; p: FactParams } | null {
  const c = claim.trim();
  for (const { d, re } of COMPILED) {
    const m = re.exec(c);
    if (m?.groups) return { def: d, p: { ...m.groups } };
  }
  return null;
}

/** Fill `{x}` / `{x:case}`: places and months by case, kinds, quarters; plain text otherwise. */
export function fill(tpl: string, p: FactParams, acc: string, fi: boolean): string {
  return tpl.replace(/\{(\w+)(?::(\w+))?\}/g, (_, name: string, mod?: string) => {
    if (name === "acc") return acc;
    const v = p[name] ?? "";
    if (name === "kind") return fi ? (KIND_FI[v] ?? v) : v;
    if (name === "q") return fi ? quarterFi(v) : v;
    if (name === "k" || name === "n" || name === "year" || name === "pct" || name === "m") return v;
    const place = findPlace(v);
    if (place) {
      if (!fi) return place.en;
      const k = (mod ?? "nom") as keyof typeof place;
      return String(place[k] ?? place.nom);
    }
    const month = findMonth(v);
    if (month) {
      if (!fi) return month.en;
      return mod === "ine" ? month.ine : mod === "gen" ? month.gen : month.part;
    }
    return v;
  });
}

const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const stripDot = (s: string) => s.replace(/[.\s]+$/, "");

/** Legacy EN fallback for claims not in the catalogue. */
function legacyEn(claim: string, acc: string): string {
  const c = stripDot(claim).replace(/\b(DE|PL|FR|BE|HR|LV|SE|EE|NL|FI|GB|US|ES|IT|LT|GR|NO|DK)\b/g, (m) => findPlace(m)?.en ?? m);
  if (/^(Has|Runs|Announced|Published|Registered|Operates|Uses|Employs|Opened|Acquired|Hired|Is|Appointed|Reported|Secured|Requires|Processes|Invoices)\b/.test(c)) return `${acc} ${lowerFirst(c)}`;
  if (/^Careers page/.test(c)) return `${acc}'s careers page ${c.replace(/^Careers page\s*/, "")}`;
  return c;
}

/** Recognisable bits of an unknown English claim, for a Finnish sentence without English words. */
function anchorsOf(claim: string): { places: string[]; products: string[]; numbers: string[] } {
  const places = new Set<string>();
  for (const m of claim.matchAll(/\b[A-Z]{2}\b/g)) {
    const pl = findPlace(m[0]);
    if (pl) places.add(pl.nom);
  }
  for (const w of claim.split(/[^\p{L}\p{N}]+/u)) {
    const pl = w.length > 3 ? findPlace(w) : null;
    if (pl) places.add(pl.nom);
  }
  const products = [...claim.matchAll(/\b(SAP(?: S\/4HANA| ECC)?|Microsoft Dynamics 365|Oracle Fusion|Visma|IFS|Infor M3|Peppol|KSeF|ViDA)\b/g)].map((m) => m[0]);
  const numbers = [...claim.matchAll(/\b\d[\d.,]*\d\b|\b\d\b/g)].map((m) => m[0]);
  return { places: [...places], products: [...new Set(products)], numbers: numbers.slice(0, 2) };
}

function fallbackFi(claim: string): string | null {
  const a = anchorsOf(claim);
  const bits = [...a.products, ...a.places];
  if (!bits.length && !a.numbers.length) return null;
  const subject = bits.length ? bits.join(", ") : a.numbers.join(", ");
  return `Yhtiönne tiedoissa nousee esiin ${subject}`;
}

export type RenderedFact = { en: string; fi: string | null; key: string | null; params: FactParams };

export function renderFact(claim: string, acc: string): RenderedFact {
  const hit = parseClaim(claim);
  if (hit) return { key: hit.def.key, params: hit.p, en: fill(hit.def.en, hit.p, acc, false), fi: fill(hit.def.fi, hit.p, acc, true) };
  return { key: null, params: {}, en: legacyEn(claim, acc), fi: fallbackFi(claim) };
}

export const factAngles = (key: string | null): string[] => FACT_DEFS.find((d) => d.key === key)?.angles ?? [];
