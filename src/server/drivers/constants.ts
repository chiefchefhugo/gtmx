/**
 * Business drivers: shared types and labels. Pure data, no server imports, safe in client components.
 *
 * A driver is a dated or ongoing event that makes an account more likely to buy: a regulation
 * deadline, a funding wave, a leadership change season, a trade fair, budget planning. Its scope
 * (countries, industries, size bands; empty = any) says which accounts it applies to.
 */
export const DRIVER_CATEGORIES = ["regulation", "funding", "leadership_change", "expansion", "tech_change", "event", "seasonal", "other"] as const;
export type DriverCategory = (typeof DRIVER_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<DriverCategory, string> = {
  regulation: "Regulation",
  funding: "Funding",
  leadership_change: "Leadership change",
  expansion: "Expansion",
  tech_change: "Technology change",
  event: "Event",
  seasonal: "Seasonal",
  other: "Other",
};

export type DriverConfidence = "confirmed" | "to_confirm";

/** Same bands as accounts.size_band and the product library. */
export const DRIVER_SIZE_BANDS = ["<50", "50-249", "250-999", "1000-4999", "5000+"] as const;

/** What a preset or an import provides for one driver. */
export type DriverSeed = {
  name: string;
  category: DriverCategory;
  categoryLabel?: string | null;
  description?: string | null;
  countries: string[];
  industries: string[];
  sizeBands: string[];
  date: string | null;
  phase?: string | null;
  sourceUrl?: string | null;
  lastChecked?: string | null;
  confidence: DriverConfidence;
  /** Finnish name and description, for Finnish drafts (voice stream, additive). Null/absent: the writer restructures the sentence. */
  nameFi?: string | null;
  descriptionFi?: string | null;
};

/** Driver as the UI sees it (dates as ISO strings). */
export type DriverDTO = DriverSeed & {
  id: string;
  presetKey: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export const categoryLabel = (d: { category: DriverCategory; categoryLabel?: string | null }) => d.categoryLabel?.trim() || CATEGORY_LABELS[d.category] || "Other";

const DAY = 86_400_000;
const utcDay = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const isoOf = (d: string | Date) => (typeof d === "string" ? d : d.toISOString()).slice(0, 10);

/** Whole days from `today` to `date` (negative when past); null for an ongoing driver. */
export function daysTo(date: string | null | undefined, today: string | Date = new Date()): number | null {
  if (!date) return null;
  return Math.round((utcDay(date) - utcDay(isoOf(today))) / DAY);
}

/** "today", "in 14 days", "in 5 months", "12 days ago", "ongoing". */
export function relDays(n: number | null): string {
  if (n === null) return "ongoing";
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  const a = Math.abs(n);
  const span = a < 60 ? `${a} days` : a < 730 ? `${Math.round(a / 30.4)} months` : `${(a / 365.25).toFixed(1)} years`;
  return n > 0 ? `in ${span}` : `${span} ago`;
}

/** Scope of a driver, and the facts about an account it is matched against. */
export type DriverScope = Pick<DriverSeed, "countries" | "industries" | "sizeBands">;
export type ScopeAccount = { countries: string[]; industry: string | null; sizeBand: string | null };

/**
 * Does a driver apply to an account? Each non-empty list must match:
 * countries (any HQ or entity country), industries (account industry contains the word, any case),
 * size bands (exact band). Mirrors scopeSql() in ./scope.ts.
 */
export function driverApplies(d: DriverScope, a: ScopeAccount): boolean {
  if (d.countries.length) {
    const cs = new Set(a.countries.map((c) => c.toUpperCase()));
    if (!d.countries.some((c) => cs.has(c.toUpperCase()))) return false;
  }
  if (d.industries.length) {
    const ind = (a.industry ?? "").toLowerCase();
    if (!ind || !d.industries.some((i) => i.trim() && ind.includes(i.trim().toLowerCase()))) return false;
  }
  if (d.sizeBands.length) {
    if (!a.sizeBand || !d.sizeBands.includes(a.sizeBand)) return false;
  }
  return true;
}

/** "FI DE · Logistics · 250-999" or "Any account". */
export const scopeSummary = (d: DriverScope) =>
  [d.countries.join(" "), d.industries.join(", "), d.sizeBands.join(", ")].filter(Boolean).join(" · ") || "Any account";
