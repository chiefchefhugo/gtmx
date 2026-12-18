/** Product <-> editor text. One line per item, so a product can be filled by typing and pressing Enter. */
import type { Product } from "@/server/library/products";

export type ProductDTO = Omit<Product, "createdAt" | "updatedAt"> & { createdAt: string; updatedAt: string };

export const SIZE_BANDS = ["<50", "50-249", "250-999", "1000-4999", "5000+"] as const;

export type FormState = {
  name: string;
  oneLiner: string;
  whoItFits: string;
  industries: string;
  sizeBands: string[];
  countries: string;
  pains: string;
  proofPoints: string;
  objections: string;
  links: string;
  pricingNotes: string;
  driverIds: string[];
};

export const EMPTY: FormState = { name: "", oneLiner: "", whoItFits: "", industries: "", sizeBands: [], countries: "", pains: "", proofPoints: "", objections: "", links: "", pricingNotes: "", driverIds: [] };

const lines = (s: string) => s.split("\n").map((x) => x.replace(/^[\s\-*\u2022]+/, "").trim()).filter(Boolean);
const csv = (s: string) => s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);

export function toForm(p: ProductDTO): FormState {
  return {
    name: p.isExample ? p.name.replace(/^Example:\s*/, "") : p.name,
    oneLiner: p.oneLiner,
    whoItFits: p.whoItFits ?? "",
    industries: p.industries.join(", "),
    sizeBands: p.sizeBands,
    countries: p.countries.join(", "),
    pains: p.pains.join("\n"),
    proofPoints: p.proofPoints.join("\n"),
    objections: p.objections.map((o) => `${o.objection} => ${o.answer}`).join("\n"),
    links: p.links.join("\n"),
    pricingNotes: p.pricingNotes ?? "",
    driverIds: p.driverIds ?? [],
  };
}

export function fromForm(f: FormState) {
  const objections = lines(f.objections).flatMap((l) => {
    const m = l.match(/^(.+?)\s*(?:=>|->|\u2192)\s*(.+)$/);
    return m ? [{ objection: m[1].trim(), answer: m[2].trim() }] : [];
  });
  return {
    name: f.name.trim(),
    oneLiner: f.oneLiner.trim(),
    whoItFits: f.whoItFits.trim() || null,
    industries: csv(f.industries),
    sizeBands: f.sizeBands,
    countries: csv(f.countries).map((c) => c.toUpperCase()),
    pains: lines(f.pains),
    proofPoints: lines(f.proofPoints),
    objections,
    links: lines(f.links),
    pricingNotes: f.pricingNotes.trim() || null,
    driverIds: f.driverIds,
  };
}

/** Lines in the objections box that have no arrow, so the editor can warn instead of silently dropping them. */
export const badObjectionLines = (s: string) => lines(s).filter((l) => !/(=>|->|\u2192)/.test(l));

/** How complete a product is: what makes drafts sharper. */
export function completeness(p: Pick<ProductDTO, "industries" | "sizeBands" | "countries" | "pains" | "proofPoints" | "objections">) {
  const missing: string[] = [];
  if (!p.industries.length) missing.push("industries");
  if (!p.sizeBands.length) missing.push("company size");
  if (!p.countries.length) missing.push("countries");
  if (!p.pains.length) missing.push("pains");
  if (!p.proofPoints.length) missing.push("proof points");
  if (!p.objections.length) missing.push("objections");
  return { done: 6 - missing.length, total: 6, missing };
}

/** A business driver as the product editor offers it. Phases share a name, so one chip per name. */
export type DriverOption = { id: string; name: string; label: string };

export function driverChips(drivers: DriverOption[]): { name: string; label: string; ids: string[] }[] {
  const by = new Map<string, { name: string; label: string; ids: string[] }>();
  for (const d of drivers) {
    const k = d.name.toLowerCase();
    const cur = by.get(k);
    if (cur) cur.ids.push(d.id);
    else by.set(k, { name: d.name, label: d.label, ids: [d.id] });
  }
  return [...by.values()].sort((a, b) => a.label.localeCompare(b.label) || a.name.localeCompare(b.name));
}
