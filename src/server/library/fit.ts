/**
 * Product fit scoring: which product from the library suits which account, and why.
 * Pure functions (no db) plus one loader. Used by drafting/assemble.ts and the account dossier.
 */
import { and, desc, eq, gt, isNull, or } from "drizzle-orm";
import { getAccountDrivers } from "../drivers/account";
import type { Db } from "../db/create";
import * as S from "../db/schema";

export type ProductRow = typeof S.products.$inferSelect;

export type FitAccount = {
  industry?: string | null;
  sizeBand?: string | null;
  employeeCount?: number | null;
  hqCountry?: string | null;
  /** Countries the account operates in (HQ plus entities). */
  countries: string[];
  /** Business drivers (upcoming or ongoing) that apply to the account. */
  drivers: { id: string; name: string; countries: string[] }[];
  /** Account facts and memory entries: where known pains show up. */
  texts: string[];
  angle?: string;
};

export type Fit = { product: ProductRow; score: number; reasons: string[]; explanation: string };

const STOP = new Set("the and for with that this from have has are was were not you your our their into over under than then when what which will can all any out per via more most less very also about while manual".split(" "));

export const tokens = (s: string): string[] =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));

/** Light stemming so "invoices" matches "invoice" and "logistics" matches "logistic". */
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, "");
const stems = (s: string) => new Set(tokens(s).map(stem));

/** "250-999" -> [250, 999]; "<50" -> [0, 49]; "5000+" -> [5000, Infinity]. */
export function bandRange(b: string): [number, number] | null {
  const s = b.replace(/[\s,\u2013\u2014]/g, (m) => (m === "\u2013" || m === "\u2014" ? "-" : "")).trim();
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^<(\d+)$/))) return [0, Number(m[1]) - 1];
  if ((m = s.match(/^(\d+)\+$/))) return [Number(m[1]), Infinity];
  if ((m = s.match(/^(\d+)-(\d+)$/))) return [Number(m[1]), Number(m[2])];
  if ((m = s.match(/^(\d+)$/))) return [Number(m[1]), Number(m[1])];
  return null;
}

export function sizeMatches(productBands: string[], acc: Pick<FitAccount, "sizeBand" | "employeeCount">): boolean {
  const accRange = acc.sizeBand ? bandRange(acc.sizeBand) : acc.employeeCount != null ? ([acc.employeeCount, acc.employeeCount] as [number, number]) : null;
  if (!accRange) return false;
  return productBands.some((b) => {
    const r = bandRange(b);
    return r ? r[0] <= accRange[1] && accRange[0] <= r[1] : false;
  });
}

/** True when a pain statement shows up in free text (stem overlap, at least 2 stems or all if shorter). */
export function painMentioned(pain: string, texts: string[]): boolean {
  const p = [...stems(pain)];
  if (p.length === 0) return false;
  const need = Math.min(2, p.length);
  const hay = stems(texts.join(" \n "));
  return p.filter((w) => hay.has(w)).length >= need;
}

export function scoreProduct(p: ProductRow, a: FitAccount): Fit {
  let score = 0;
  const reasons: string[] = [];

  const answered = a.drivers.filter((d) => (p.driverIds ?? []).includes(d.id));
  const driverCountries = new Set(a.drivers.flatMap((d) => d.countries));
  const inDriverCountry = p.countries.filter((c) => driverCountries.has(c));
  if (answered.length) {
    score += 4 * Math.min(answered.length, 2);
    reasons.push(`it answers ${answered[0].name}${answered.length > 1 ? ` and ${answered.length - 1} more` : ""}`);
  } else if (inDriverCountry.length) {
    score += 3 * Math.min(inDriverCountry.length, 2);
    reasons.push(`a business driver applies in ${inDriverCountry.join(", ")}, where it works`);
  } else {
    const op = p.countries.filter((c) => a.countries.includes(c));
    if (op.length) {
      score += 1.5;
      reasons.push(`it covers ${op.join(", ")}, where they operate`);
    }
  }

  const ind = a.industry ? stems(a.industry) : new Set<string>();
  const industryHit = p.industries.find((i) => [...stems(i)].some((w) => ind.has(w)));
  if (industryHit) {
    score += 3;
    reasons.push(`built for ${industryHit.toLowerCase()}`);
  } else if (ind.size && `${p.whoItFits ?? ""} ${p.triggers.join(" ")}`.length && [...stems(`${p.whoItFits ?? ""} ${p.triggers.join(" ")}`)].some((w) => w.length > 3 && ind.has(w))) {
    score += 2;
    reasons.push(`suited to ${a.industry!.toLowerCase()}`);
  }

  if (p.sizeBands.length && sizeMatches(p.sizeBands, a)) {
    score += 2;
    reasons.push(`right size (${a.sizeBand ?? `${a.employeeCount} people`})`);
  }

  const pains = p.pains.filter((x) => painMentioned(x, a.texts));
  if (pains.length) {
    score += Math.min(pains.length, 3) * 2.5;
    reasons.push(`their notes mention "${pains[0].toLowerCase()}"`);
  }

  const text = `${p.whoItFits ?? ""} ${p.triggers.join(" ")} ${p.oneLiner}`.toLowerCase();
  const namesDriver = a.drivers.some((d) => [...stems(d.name)].some((w) => w.length > 3 && stems(text).has(w)));
  if (namesDriver && !answered.length && !inDriverCountry.length) score += 1;
  if (a.angle === "ap_pain" && /invoice|payable|manual/.test(text)) score += 2;
  if (a.angle === "erp" && /erp/.test(text)) score += 2;
  if (a.angle === "driver" && (answered.length || namesDriver)) score += 2;

  const explanation = reasons.length ? reasons[0].charAt(0).toUpperCase() + reasons.join("; ").slice(1) : "No specific match yet";
  return { product: p, score, reasons, explanation };
}

export function rankFit(rows: ProductRow[], a: FitAccount): Fit[] {
  return rows.map((p) => scoreProduct(p, a)).sort((x, y) => y.score - x.score || x.product.name.localeCompare(y.product.name));
}

/** Everything needed to score one account: industry, size, operating countries, business drivers, notes. */
export async function loadFitAccount(db: Db, accountId: string, now = new Date(), angle?: string): Promise<FitAccount | null> {
  const [a] = await db.select().from(S.accounts).where(eq(S.accounts.id, accountId));
  if (!a) return null;
  const [locs, drivers, facts, memory] = await Promise.all([
    db.select({ country: S.accountLocations.country }).from(S.accountLocations).where(eq(S.accountLocations.accountId, accountId)),
    getAccountDrivers(db, accountId, { now }),
    db
      .select({ claim: S.accountFacts.claim })
      .from(S.accountFacts)
      .where(and(eq(S.accountFacts.accountId, accountId), or(isNull(S.accountFacts.expiresAt), gt(S.accountFacts.expiresAt, now))))
      .orderBy(desc(S.accountFacts.foundAt))
      .limit(30),
    db.select({ entry: S.accountMemory.entry }).from(S.accountMemory).where(eq(S.accountMemory.accountId, accountId)).orderBy(desc(S.accountMemory.createdAt)).limit(20),
  ]);
  return {
    industry: a.industry,
    sizeBand: a.sizeBand,
    employeeCount: a.employeeCount,
    hqCountry: a.hqCountry,
    countries: [...new Set([...(a.hqCountry ? [a.hqCountry] : []), ...locs.map((l) => l.country)])],
    drivers: drivers.filter((d) => d.kind === "driver").map((d) => ({ id: d.id, name: d.name, countries: d.countries })),
    texts: [...facts.map((f) => f.claim), ...memory.map((m) => m.entry), a.notes ?? "", a.description ?? ""],
    angle,
  };
}

/** Real products only: the seeded examples carry fictional proof points and must never reach a draft. */
export async function bestFitForAccount(db: Db, accountId: string, now = new Date()): Promise<Fit | null> {
  const [acc, rows] = await Promise.all([loadFitAccount(db, accountId, now), db.select().from(S.products).where(eq(S.products.isExample, false))]);
  if (!acc || rows.length === 0) return null;
  const top = rankFit(rows, acc)[0];
  return top && top.score > 0 ? top : null;
}
