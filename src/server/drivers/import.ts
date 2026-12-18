/** Parse a pasted table or CSV into business drivers. Pure, no db. */
import Papa from "papaparse";
import { parseCountryList } from "../lib/normalize";
import { CATEGORY_LABELS, DRIVER_CATEGORIES, type DriverCategory, type DriverSeed } from "./constants";

export type DriverParseResult = { drivers: DriverSeed[]; errors: { row: number; message: string }[] };

type Field = "name" | "category" | "description" | "countries" | "industries" | "sizeBands" | "date" | "phase" | "sourceUrl" | "confidence" | "lastChecked";

const FIELD: Record<string, Field> = {
  name: "name", driver: "name", event: "name", title: "name",
  category: "category", type: "category", kind: "category",
  description: "description", details: "description", note: "description", notes: "phase",
  countries: "countries", country: "countries", markets: "countries",
  industries: "industries", industry: "industries", sectors: "industries",
  size: "sizeBands", sizes: "sizeBands", "size bands": "sizeBands", size_bands: "sizeBands", "company size": "sizeBands",
  date: "date", when: "date", deadline: "date", "start date": "date",
  phase: "phase", stage: "phase",
  source: "sourceUrl", "source url": "sourceUrl", source_url: "sourceUrl", url: "sourceUrl", link: "sourceUrl",
  confidence: "confidence", confirmed: "confidence", status: "confidence",
  "last checked": "lastChecked", last_checked: "lastChecked", checked: "lastChecked",
};

const canon = (h: string) => h.trim().toLowerCase().replace(/\s+/g, " ");
const list = (s: string) => s.split(/[;|\n,]+/).map((x) => x.trim()).filter(Boolean);
const SIZE = /^(<\d+|\d+\+|\d+-\d+)$/;

/** "regulation", "Leadership change", "leadership_change" -> the enum; anything else -> other + its own label. */
export function parseCategory(s: string): { category: DriverCategory; categoryLabel: string | null } {
  const t = s.trim();
  if (!t) return { category: "other", categoryLabel: null };
  const k = t.toLowerCase().replace(/[\s-]+/g, "_");
  const hit = DRIVER_CATEGORIES.find((c) => c === k || CATEGORY_LABELS[c].toLowerCase() === t.toLowerCase());
  return hit ? { category: hit, categoryLabel: null } : { category: "other", categoryLabel: t.slice(0, 60) };
}

/** YYYY-MM-DD, DD/MM/YYYY, DD.MM.YYYY; "", "ongoing", "-" -> null; anything else -> undefined (an error). */
export function parseDriverDate(s: string): string | null | undefined {
  const t = s.trim();
  if (!t || /^(ongoing|always|n\/a|-|—)$/i.test(t)) return null;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let y: number, mo: number, d: number;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/))) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else return undefined;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return undefined;
  return dt.toISOString().slice(0, 10);
}

/**
 * CSV or a table pasted from a spreadsheet (tabs). The first row is the header; it needs at least
 * a name column. Unknown columns are ignored.
 */
export function parseDrivers(text: string): DriverParseResult {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, "").trim(), { skipEmptyLines: "greedy" });
  const rows = parsed.data;
  const drivers: DriverSeed[] = [];
  const errors: DriverParseResult["errors"] = [];
  if (rows.length < 2) return { drivers, errors: [{ row: 1, message: "Needs a header row and at least one driver" }] };
  const cols = rows[0].map((h) => FIELD[canon(h)] ?? null);
  if (!cols.includes("name")) return { drivers, errors: [{ row: 1, message: "Header needs a name column" }] };
  rows.slice(1).forEach((r, i) => {
    const row = i + 2;
    const raw: Partial<Record<Field, string>> = {};
    cols.forEach((c, j) => {
      if (c && r[j]?.trim()) raw[c] = raw[c] ? `${raw[c]}; ${r[j].trim()}` : r[j].trim();
    });
    const name = (raw.name ?? "").slice(0, 200);
    if (!name) return void errors.push({ row, message: "Missing name" });
    const date = parseDriverDate(raw.date ?? "");
    if (date === undefined) return void errors.push({ row, message: `${name}: date "${raw.date}" is not YYYY-MM-DD or DD/MM/YYYY` });
    const checked = parseDriverDate(raw.lastChecked ?? "");
    const conf = (raw.confidence ?? "").toLowerCase();
    drivers.push({
      name,
      ...parseCategory(raw.category ?? ""),
      description: raw.description?.slice(0, 2000) || null,
      countries: parseCountryList(raw.countries ?? ""),
      industries: list(raw.industries ?? ""),
      sizeBands: list(raw.sizeBands ?? "").map((x) => x.replace(/\s+/g, "").replace("\u2013", "-")).filter((x) => SIZE.test(x)),
      date,
      phase: raw.phase?.slice(0, 500) || null,
      sourceUrl: /^https?:\/\//i.test(raw.sourceUrl ?? "") ? raw.sourceUrl! : null,
      lastChecked: checked ?? null,
      confidence: /^(to.?confirm|no|false|unconfirmed|draft|maybe)$/.test(conf) ? "to_confirm" : "confirmed",
    });
  });
  return { drivers, errors };
}

export const DRIVER_CSV_TEMPLATE =
  "name,category,date,countries,industries,sizes,phase,description,source,confidence\r\n" +
  '"Nordic logistics fair","Trade fair","2027-03-10","FI;SE","Logistics","","Stand B12","Buyers plan next year\'s tools here.","https://example.com","confirmed"\r\n';
