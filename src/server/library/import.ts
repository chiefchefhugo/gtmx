/** Parse pasted text or a CSV into product drafts. Pure, no db. */
import Papa from "papaparse";
import { parseCountryList } from "../lib/normalize";

export type ProductInput = {
  name: string;
  oneLiner: string;
  whoItFits: string | null;
  industries: string[];
  sizeBands: string[];
  countries: string[];
  pains: string[];
  proofPoints: string[];
  objections: { objection: string; answer: string }[];
  links: string[];
  pricingNotes: string | null;
  /** Business drivers it answers (drivers.id). Set in the editor; imports leave it empty. */
  driverIds?: string[];
};

export type ParseResult = { products: ProductInput[]; errors: { row: number; message: string }[] };

const FIELD: Record<string, keyof ProductInput | "ignore"> = {
  name: "name", product: "name", title: "name",
  oneliner: "oneLiner", "one-liner": "oneLiner", "one liner": "oneLiner", one_liner: "oneLiner", tagline: "oneLiner", summary: "oneLiner",
  whoitfits: "whoItFits", "who it fits": "whoItFits", who_it_fits: "whoItFits", "who for": "whoItFits", "who it's for": "whoItFits", audience: "whoItFits",
  industries: "industries", industry: "industries", sectors: "industries",
  size: "sizeBands", sizes: "sizeBands", "company size": "sizeBands", size_bands: "sizeBands", sizebands: "sizeBands",
  countries: "countries", country: "countries", markets: "countries",
  pains: "pains", pain: "pains", "pains removed": "pains", problems: "pains",
  proof: "proofPoints", "proof points": "proofPoints", proof_points: "proofPoints", proofpoints: "proofPoints", outcomes: "proofPoints", results: "proofPoints",
  objections: "objections", objection: "objections", faq: "objections",
  links: "links", link: "links", url: "links", urls: "links",
  pricing: "pricingNotes", "pricing notes": "pricingNotes", pricing_notes: "pricingNotes",
};

const canon = (h: string) => h.trim().toLowerCase().replace(/\s+/g, " ");
const SIZE = /^(<\s*\d+|\d+\s*\+|\d+\s*[-\u2013]\s*\d+)$/;

const clean = (s: string) => s.replace(/^[\s\-*\u2022]+/, "").trim();

/** Split a list cell on ; | or new lines (commas stay: proof points contain them). */
export function splitList(s: string, alsoComma = false): string[] {
  const re = alsoComma ? /[;|\n,]+/ : /[;|\n]+/;
  return s.split(re).map(clean).filter(Boolean);
}

/** "Too expensive => Pays back in 9 months" per item. Accepts =>, ->, or an arrow. */
export function parseObjections(s: string): { objection: string; answer: string }[] {
  const out: { objection: string; answer: string }[] = [];
  for (const item of splitList(s)) {
    const m = item.match(/^(.+?)\s*(?:=>|->|\u2192|::)\s*(.+)$/s);
    if (m) out.push({ objection: m[1].trim().replace(/^["\u201c]|["\u201d]$/g, ""), answer: m[2].trim() });
  }
  return out;
}

function normSizes(s: string): string[] {
  return splitList(s, true).map((x) => x.replace(/\s+/g, "").replace("\u2013", "-")).filter((x) => SIZE.test(x));
}

function fill(raw: Partial<Record<keyof ProductInput, string>>): ProductInput {
  return {
    name: (raw.name ?? "").trim(),
    oneLiner: (raw.oneLiner ?? "").trim(),
    whoItFits: raw.whoItFits?.trim() || null,
    industries: splitList(raw.industries ?? "", true),
    sizeBands: normSizes(raw.sizeBands ?? ""),
    countries: parseCountryList(raw.countries ?? ""),
    pains: splitList(raw.pains ?? ""),
    proofPoints: splitList(raw.proofPoints ?? ""),
    objections: parseObjections(raw.objections ?? ""),
    links: splitList(raw.links ?? "", true).filter((l) => /^https?:\/\//i.test(l)),
    pricingNotes: raw.pricingNotes?.trim() || null,
  };
}

function validate(p: ProductInput, row: number, errors: ParseResult["errors"], products: ProductInput[]) {
  if (!p.name) return void errors.push({ row, message: "Missing product name" });
  if (!p.oneLiner) return void errors.push({ row, message: `${p.name}: missing one-liner` });
  products.push(p);
}

export function parseProductCsv(text: string): ParseResult {
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { skipEmptyLines: "greedy" });
  const rows = parsed.data;
  const errors: ParseResult["errors"] = [];
  const products: ProductInput[] = [];
  if (rows.length < 2) return { products, errors: [{ row: 1, message: "Needs a header row and at least one product" }] };
  const cols = rows[0].map((h) => FIELD[canon(h)] ?? "ignore");
  if (!cols.includes("name") || !cols.includes("oneLiner")) {
    return { products, errors: [{ row: 1, message: "Header needs at least name and one_liner columns" }] };
  }
  rows.slice(1).forEach((r, i) => {
    const raw: Partial<Record<keyof ProductInput, string>> = {};
    cols.forEach((c, j) => {
      if (c !== "ignore" && r[j]?.trim()) raw[c] = raw[c] ? `${raw[c]};${r[j]}` : r[j];
    });
    validate(fill(raw), i + 2, errors, products);
  });
  return { products, errors };
}

/**
 * Pasted text. Products are separated by a line of --- (or a blank line before a new "Name:" line).
 * Each block is "Label: value" lines (lists with ; or bullet lines), or bare: first line = name,
 * second = one-liner, bullets = proof points.
 */
export function parseProductText(text: string): ParseResult {
  const blocks = text.replace(/\r/g, "").split(/\n\s*-{3,}\s*\n|\n\s*\n(?=\s*name\s*:)/i).map((b) => b.trim()).filter(Boolean);
  const errors: ParseResult["errors"] = [];
  const products: ProductInput[] = [];
  blocks.forEach((block, i) => {
    const lines = block.split("\n");
    const raw: Partial<Record<keyof ProductInput, string>> = {};
    let current: keyof ProductInput | null = null;
    const labelled = lines.some((l) => {
      const m = l.match(/^([A-Za-z][A-Za-z '\-_]{1,24}):\s*/);
      return !!m && !!FIELD[canon(m[1])] && FIELD[canon(m[1])] !== "ignore";
    });
    if (labelled) {
      for (const l of lines) {
        const m = l.match(/^([A-Za-z][A-Za-z '\-_]{1,24}):\s*(.*)$/);
        const f = m ? FIELD[canon(m[1])] : undefined;
        if (m && f && f !== "ignore") {
          current = f;
          raw[f] = m[2];
        } else if (current && l.trim()) {
          raw[current] = `${raw[current] ?? ""}\n${l.trim()}`;
        }
      }
    } else {
      const [name, one, ...rest] = lines.map((l) => l.trim()).filter(Boolean);
      raw.name = name;
      raw.oneLiner = one;
      raw.proofPoints = rest.join("\n");
    }
    validate(fill(raw), i + 1, errors, products);
  });
  if (!blocks.length) errors.push({ row: 1, message: "Nothing to import" });
  return { products, errors };
}

/** CSV when the first line looks like a header with commas, text otherwise. */
export function parseProducts(text: string): ParseResult {
  const first = text.trim().split("\n")[0] ?? "";
  const headerish = first.split(",").map((h) => FIELD[canon(h)]).filter(Boolean).length >= 2;
  return headerish ? parseProductCsv(text) : parseProductText(text);
}

export const CSV_TEMPLATE =
  "name,one_liner,industries,sizes,countries,pains,proof_points,objections,links\r\n" +
  '"Example product","One sentence on what it does.","Logistics;Retail","250-999;1000-4999","DE;FR","Manual AP keying;Late compliance readiness","Finnish logistics group cut AP keying 70%","Too expensive => Pays back in 9 months","https://example.com"\r\n';
