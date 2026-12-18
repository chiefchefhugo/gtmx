/**
 * Preset "EU e-invoicing mandates": B2B e-invoicing / e-reporting milestones by country.
 * Dates were checked on 2026-12-18 against the sources below. Where a source is a vendor
 * summary or the law is still a draft, `confirmed` is false and the UI says "to confirm".
 * Installed into the `drivers` table (one driver per phase); see ./index.ts.
 */
import type { DriverSeed } from "../constants";

export type MandatePhase = {
  /** ISO date (YYYY-MM-DD) the obligation starts. */
  date: string;
  /** Short label, e.g. "Small and micro-enterprises must issue". */
  label: string;
  kind: "e-invoicing" | "e-reporting";
  sourceUrl: string;
  /** false renders as "to confirm". */
  confirmed: boolean;
};

export type CountryMandate = {
  code: string; // ISO 3166-1 alpha-2
  name: string;
  /** Milestones, past and future; past ones stay for context. */
  phases: MandatePhase[];
  lastChecked: string;
  note?: string;
};

const CHECKED = "2026-12-18";
const TAXUALLY = "https://www.taxually.com/blog/e-invoicing-mandates-by-country-2026";
const FINTUA = "https://fintua.com/blog/einvoicing-mandate-watch-list-2026/";
const VIDA_FI = "https://www.forvismazars.com/fi/en/services/tax/finland-vat-in-the-digital-age-vida";
const SPAIN = "https://tradeshift.com/resources/compliance/spain-b2b-e-invoicing-mandate-2027/";
const ORIGIN = "https://originstamp.com/en/blog/reader/eu-e-invoicing-mandates-timeline-2026-2030";
const VIDA = "https://taxation-customs.ec.europa.eu/taxation/vat/vat-digital-age-vida_en";

export const MANDATES: CountryMandate[] = [
  {
    code: "FI", name: "Finland", lastChecked: CHECKED,
    note: "No domestic B2B mandate expected before ViDA; buyers may request structured e-invoices.",
    phases: [{ date: "2030-07-01", label: "ViDA: e-invoicing for intra-EU B2B supplies", kind: "e-invoicing", sourceUrl: VIDA_FI, confirmed: true }],
  },
  {
    code: "BE", name: "Belgium", lastChecked: CHECKED,
    phases: [
      { date: "2026-01-01", label: "B2B e-invoicing mandatory (Peppol)", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
      { date: "2028-01-01", label: "E-reporting planned (coalition agreement, not yet law)", kind: "e-reporting", sourceUrl: TAXUALLY, confirmed: false },
    ],
  },
  {
    code: "PL", name: "Poland", lastChecked: CHECKED,
    note: "A draft bill (20 Oct 2026) would defer KSeF penalties to 31 Dec 2027; not yet law.",
    phases: [
      { date: "2026-02-01", label: "KSeF: taxpayers above PLN 200m", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
      { date: "2026-04-01", label: "KSeF: all other taxpayers", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
      { date: "2027-01-01", label: "KSeF: smallest taxpayers (up to PLN 10,000 a month)", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
    ],
  },
  {
    code: "FR", name: "France", lastChecked: CHECKED,
    phases: [
      { date: "2026-09-01", label: "Receive for all; large and mid-sized issue", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
      { date: "2027-09-01", label: "Small and micro-enterprises issue", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
    ],
  },
  {
    code: "DE", name: "Germany", lastChecked: CHECKED,
    phases: [
      { date: "2025-01-01", label: "All businesses must receive e-invoices", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
      { date: "2027-01-01", label: "Issue: turnover above EUR 800,000", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
      { date: "2028-01-01", label: "Issue: all businesses", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
    ],
  },
  {
    code: "ES", name: "Spain", lastChecked: CHECKED,
    note: "Royal Decree adopted 24 Mar 2026 per a vendor summary; check the BOE text. VeriFactu (invoicing software): 1 Jan 2027 for corporate taxpayers.",
    phases: [
      { date: "2027-07-01", label: "Crea y Crece: companies above EUR 8m turnover", kind: "e-invoicing", sourceUrl: SPAIN, confirmed: false },
      { date: "2028-07-01", label: "Crea y Crece: all other taxpayers (mid-2028)", kind: "e-invoicing", sourceUrl: SPAIN, confirmed: false },
    ],
  },
  {
    code: "HR", name: "Croatia", lastChecked: CHECKED,
    phases: [
      { date: "2026-01-01", label: "eRačun for VAT-registered businesses", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
      { date: "2027-01-01", label: "eRačun for non-VAT-registered taxpayers", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
    ],
  },
  {
    code: "GR", name: "Greece", lastChecked: CHECKED,
    phases: [
      { date: "2026-03-02", label: "Phase 1: revenue above EUR 1m", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
      { date: "2026-11-02", label: "Phase 2: all other businesses (transition to 31 Jan 2027)", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true },
      { date: "2027-02-01", label: "ERP-only transmission to myDATA ends", kind: "e-reporting", sourceUrl: TAXUALLY, confirmed: true },
    ],
  },
  {
    code: "RO", name: "Romania", lastChecked: CHECKED,
    note: "RO e-Factura B2B live since 1 Jan 2024; no further national phase found.",
    phases: [{ date: "2024-01-01", label: "RO e-Factura B2B mandatory", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true }],
  },
  {
    code: "IT", name: "Italy", lastChecked: CHECKED,
    note: "SDI live since 2019; no further national phase found.",
    phases: [{ date: "2019-01-01", label: "SDI e-invoicing mandatory", kind: "e-invoicing", sourceUrl: ORIGIN, confirmed: true }],
  },
  {
    code: "EE", name: "Estonia", lastChecked: CHECKED,
    phases: [{ date: "2027-01-01", label: "Real-time VAT reporting (reported plan)", kind: "e-reporting", sourceUrl: TAXUALLY, confirmed: false }],
  },
  {
    code: "LV", name: "Latvia", lastChecked: CHECKED,
    phases: [{ date: "2028-01-01", label: "B2B e-invoicing (Peppol)", kind: "e-invoicing", sourceUrl: TAXUALLY, confirmed: true }],
  },
  {
    code: "LT", name: "Lithuania", lastChecked: CHECKED,
    note: "No national B2B phase found in the sources checked; showing the EU ViDA date.",
    phases: [{ date: "2030-07-01", label: "ViDA: e-invoicing for intra-EU B2B supplies", kind: "e-invoicing", sourceUrl: VIDA, confirmed: false }],
  },
  {
    code: "DK", name: "Denmark", lastChecked: CHECKED,
    note: "Sources checked give no national B2B e-invoicing date; showing the EU ViDA date.",
    phases: [{ date: "2030-07-01", label: "ViDA: e-invoicing for intra-EU B2B supplies", kind: "e-invoicing", sourceUrl: VIDA, confirmed: false }],
  },
  {
    code: "SE", name: "Sweden", lastChecked: CHECKED,
    note: "Sources checked give no national B2B e-invoicing date; showing the EU ViDA date.",
    phases: [{ date: "2030-07-01", label: "ViDA: e-invoicing for intra-EU B2B supplies", kind: "e-invoicing", sourceUrl: VIDA, confirmed: false }],
  },
  {
    code: "NO", name: "Norway", lastChecked: CHECKED,
    note: "Non-EU. One vendor watch list gives 1 Jan 2027; not confirmed against Norwegian authorities.",
    phases: [{ date: "2027-01-01", label: "B2B e-invoicing (reported)", kind: "e-invoicing", sourceUrl: FINTUA, confirmed: false }],
  },
];

/** Named systems read better than "e-invoicing": "Poland KSeF in 14 days". Peppol is a network, not a mandate name. */
const SYSTEM = /\b(KSeF|ViDA|eRa\u010dun|SDI|e-Factura|Crea y Crece|myDATA|VeriFactu)\b/;

/** Finnish names (voice stream): "Poland KSeF" -> "Puolan KSeF-velvoite". */
const GEN_FI: Record<string, string> = {
  FI: "Suomen", BE: "Belgian", PL: "Puolan", FR: "Ranskan", DE: "Saksan", ES: "Espanjan", HR: "Kroatian", GR: "Kreikan", RO: "Romanian",
  IT: "Italian", EE: "Viron", LV: "Latvian", LT: "Liettuan", DK: "Tanskan", SE: "Ruotsin", NO: "Norjan",
};
const TERM_FI: Record<string, string> = {
  KSeF: "KSeF-velvoite", ViDA: "ViDA-velvoite", "eRa\u010dun": "eRa\u010dun-velvoite", SDI: "SDI-velvoite", "e-Factura": "e-Factura-velvoite",
  "Crea y Crece": "Crea y Crece -velvoite", myDATA: "myDATA-velvoite", VeriFactu: "VeriFactu-velvoite",
  "e-invoicing": "verkkolaskuvelvoite", "e-reporting": "sähköinen raportointivelvoite",
};
const NOTE_FI: Record<string, string> = {
  RO: "Romanian B2B-verkkolaskuvelvoite on ollut voimassa 1.1.2024 alkaen; uutta kansallista vaihetta ei ole.",
  IT: "SDI on ollut käytössä vuodesta 2019; uutta kansallista vaihetta ei ole.",
  SE: "Lähteiden mukaan kansallista B2B-verkkolaskupäivää ei ole; näytetään EU:n ViDA-päivä.",
  DK: "Lähteiden mukaan kansallista B2B-verkkolaskupäivää ei ole; näytetään EU:n ViDA-päivä.",
  LT: "Kansallista B2B-vaihetta ei löytynyt; näytetään EU:n ViDA-päivä.",
};

/** One driver per phase, named "<Country> <system or kind>", e.g. "Germany e-invoicing". */
export function mandateDrivers(table: CountryMandate[] = MANDATES): DriverSeed[] {
  return table.flatMap((m) =>
    m.phases.map((p) => ({
      name: `${m.name} ${p.label.match(SYSTEM)?.[1] ?? p.kind}`,
      category: "regulation" as const,
      categoryLabel: "E-invoicing mandate",
      description: m.note ?? null,
      nameFi: `${GEN_FI[m.code] ?? m.name} ${TERM_FI[p.label.match(SYSTEM)?.[1] ?? p.kind] ?? ""}`.trim(),
      descriptionFi: NOTE_FI[m.code] ?? null,
      countries: [m.code],
      industries: [],
      sizeBands: [],
      date: p.date,
      phase: p.label,
      sourceUrl: p.sourceUrl,
      lastChecked: m.lastChecked,
      confidence: p.confirmed ? ("confirmed" as const) : ("to_confirm" as const),
    })),
  );
}
