/** Normalisation helpers shared by import, mail matching and the API. Pure functions. */

const LEGAL_SUFFIXES =
  /\b(oyj|oy|ab|abp|ky|tmi|ry|plc|ltd|limited|inc|llc|gmbh|ag|as|asa|a\/s|aps|sa|sas|bv|nv|spa|srl|sp\.? z o\.?o\.?|group|konserni)\b\.?/g;

/** Key for fuzzy company de-duplication: lower-case, accents kept, legal suffixes and punctuation removed. */
export function nameKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFC")
    .replace(LEGAL_SUFFIXES, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** "https://www.Example.fi/about" -> "example.fi". Returns null when no plausible domain. */
export function normalizeDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.trim().toLowerCase();
  if (!s) return null;
  if (s.includes("@")) s = s.split("@").pop()!;
  s = s.replace(/^[a-z]+:\/\//, "").replace(/^www\d?\./, "");
  s = s.split(/[/?#:\s]/)[0];
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) return null;
  return s;
}

export function normalizeEmail(input: string | null | undefined): string | null {
  if (!input) return null;
  const s = input.trim().toLowerCase().replace(/^mailto:/, "");
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
}

/** Domains that never identify a company. */
export const FREEMAIL = new Set([
  "gmail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "icloud.com",
  "me.com",
  "protonmail.com",
  "proton.me",
  "luukku.com",
  "suomi24.fi",
]);

export function websiteUrl(domain: string | null): string | null {
  return domain ? `https://www.${domain}` : null;
}

// ISO 3166-1 alpha-2 from common English, Finnish and Swedish names.
const COUNTRY_NAMES: Record<string, string> = {
  finland: "FI", suomi: "FI",
  sweden: "SE", ruotsi: "SE", sverige: "SE",
  norway: "NO", norja: "NO", norge: "NO",
  denmark: "DK", tanska: "DK", danmark: "DK",
  estonia: "EE", viro: "EE", eesti: "EE",
  latvia: "LV", latvija: "LV",
  lithuania: "LT", liettua: "LT",
  germany: "DE", saksa: "DE", deutschland: "DE", tyskland: "DE",
  poland: "PL", puola: "PL", polska: "PL",
  france: "FR", ranska: "FR",
  belgium: "BE", belgia: "BE",
  netherlands: "NL", alankomaat: "NL", hollanti: "NL", holland: "NL",
  spain: "ES", espanja: "ES",
  italy: "IT", italia: "IT",
  croatia: "HR", kroatia: "HR",
  greece: "GR", kreikka: "GR",
  portugal: "PT", portugali: "PT",
  austria: "AT", itävalta: "AT",
  switzerland: "CH", sveitsi: "CH",
  ireland: "IE", irlanti: "IE",
  "united kingdom": "GB", uk: "GB", "great britain": "GB", britannia: "GB", "iso-britannia": "GB", england: "GB", englanti: "GB",
  "united states": "US", usa: "US", us: "US", yhdysvallat: "US",
  canada: "CA", kanada: "CA",
  china: "CN", kiina: "CN",
  india: "IN", intia: "IN",
  russia: "RU", venäjä: "RU",
  "czech republic": "CZ", czechia: "CZ", tšekki: "CZ",
  hungary: "HU", unkari: "HU",
  romania: "RO",
  slovakia: "SK",
  slovenia: "SI",
  bulgaria: "BG",
  luxembourg: "LU",
  "european union": "EU", eu: "EU",
};
const ISO2 = new Set(Object.values(COUNTRY_NAMES));

export function normalizeCountry(input: string | null | undefined): string | null {
  if (!input) return null;
  const s = input.trim();
  if (!s) return null;
  if (/^[A-Za-z]{2}$/.test(s)) {
    const up = s.toUpperCase();
    return up === "UK" ? "GB" : up;
  }
  return COUNTRY_NAMES[s.toLowerCase()] ?? (ISO2.has(s.toUpperCase()) ? s.toUpperCase() : null);
}

/** "PL; DE, Sweden / EE" -> ["PL","DE","SE","EE"] (unknown names dropped). */
export function parseCountryList(input: string | null | undefined): string[] {
  if (!input) return [];
  const out = new Set<string>();
  for (const part of input.split(/[;,/|\n]+/)) {
    const c = normalizeCountry(part);
    if (c) out.add(c);
  }
  return [...out];
}

export function parseInteger(input: string | null | undefined): number | null {
  if (!input) return null;
  const s = input.replace(/[\s\u00a0]/g, "").replace(/[,.](?=\d{3}\b)/g, "");
  const m = s.match(/-?\d+/);
  return m ? Number.parseInt(m[0], 10) : null;
}

export function sizeBandFor(employees: number | null): string | null {
  if (employees == null) return null;
  if (employees < 50) return "<50";
  if (employees < 250) return "50-249";
  if (employees < 1000) return "250-999";
  if (employees < 5000) return "1000-4999";
  return "5000+";
}

export function splitTags(input: string | null | undefined): string[] {
  if (!input) return [];
  return [...new Set(input.split(/[;,|]+/).map((t) => t.trim()).filter(Boolean))];
}

/** "Mikko Virtanen" -> {first, last}; also handles "Virtanen, Mikko". */
export function splitName(full: string): { firstName: string | null; lastName: string | null } {
  const s = full.trim().replace(/\s+/g, " ");
  if (!s) return { firstName: null, lastName: null };
  if (s.includes(",")) {
    const [last, first] = s.split(",").map((x) => x.trim());
    return { firstName: first || null, lastName: last || null };
  }
  const parts = s.split(" ");
  if (parts.length === 1) return { firstName: parts[0], lastName: null };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}

const SENIORITY_RULES: [RegExp, "c_level" | "vp" | "director" | "head" | "manager" | "specialist"][] = [
  [/\b(ceo|cfo|cio|cto|coo|chief|toimitusjohtaja|talousjohtaja|tietohallintojohtaja)\b/i, "c_level"],
  [/\b(vp|vice president|svp|evp|varatoimitusjohtaja)\b/i, "vp"],
  [/\b(director|johtaja)\b/i, "director"],
  [/\b(head of|lead|päällikkö|vetäjä)\b/i, "head"],
  [/\b(manager|controller|esimies|esihenkilö)\b/i, "manager"],
  [/\b(specialist|analyst|accountant|asiantuntija|kirjanpitäjä|ostoreskontra|coordinator)\b/i, "specialist"],
];

export function seniorityFromTitle(title: string | null | undefined) {
  if (!title) return null;
  for (const [re, s] of SENIORITY_RULES) if (re.test(title)) return s;
  return "other" as const;
}
