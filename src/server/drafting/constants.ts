/**
 * Drafting constants shared by the server pipeline and the compose UI.
 * Pure data, no server imports, safe in client components.
 */
export type DraftChannel = "email" | "linkedin" | "call";
export type DraftLanguage = "en" | "fi";

export const CHANNELS: { id: DraftChannel; label: string; hint: string }[] = [
  { id: "email", label: "Email", hint: "Opens in Outlook" },
  { id: "linkedin", label: "LinkedIn note", hint: "Under 300 characters" },
  { id: "call", label: "Call script", hint: "Talking points" },
];

export const LINKEDIN_LIMIT = 300;

export const ANGLES: { id: string; label: string; hint: string }[] = [
  { id: "auto", label: "Best fit", hint: "Let GTMx choose" },
  { id: "driver", label: "Why now / key event", hint: "Lead with the business driver" },
  { id: "peer_proof", label: "Peer proof", hint: "What similar firms did" },
  { id: "ap_pain", label: "AP effort", hint: "Manual invoice work" },
  { id: "erp", label: "ERP change", hint: "Ride the ERP project" },
  { id: "follow_up", label: "Follow-up", hint: "Build on last touch" },
];

/** "mandate" is the old id of the driver angle, kept so earlier drafts still read right. */
export const angleLabel = (id: string | null | undefined) => ANGLES.find((a) => a.id === (id === "mandate" ? "driver" : id))?.label ?? (id ? id.replace(/_/g, " ") : "Best fit");

/** Default similarity threshold for the "unique opening" gate (shingle Jaccard). Override with GTMX_DRAFT_SIMILARITY. */
export const DEFAULT_SIMILARITY_THRESHOLD = 0.45;

/** Reading speed used for the reading-time estimate. */
export const WORDS_PER_MINUTE = 230;

export const COUNTRY_NAMES: Record<string, { en: string; fi: string }> = {
  FI: { en: "Finland", fi: "Suomi" },
  SE: { en: "Sweden", fi: "Ruotsi" },
  NO: { en: "Norway", fi: "Norja" },
  DK: { en: "Denmark", fi: "Tanska" },
  EE: { en: "Estonia", fi: "Viro" },
  LV: { en: "Latvia", fi: "Latvia" },
  LT: { en: "Lithuania", fi: "Liettua" },
  DE: { en: "Germany", fi: "Saksa" },
  PL: { en: "Poland", fi: "Puola" },
  FR: { en: "France", fi: "Ranska" },
  BE: { en: "Belgium", fi: "Belgia" },
  NL: { en: "the Netherlands", fi: "Alankomaat" },
  ES: { en: "Spain", fi: "Espanja" },
  IT: { en: "Italy", fi: "Italia" },
  HR: { en: "Croatia", fi: "Kroatia" },
  GR: { en: "Greece", fi: "Kreikka" },
  GB: { en: "the UK", fi: "Britannia" },
  US: { en: "the US", fi: "Yhdysvallat" },
  EU: { en: "the EU", fi: "EU" },
};

export const countryName = (code: string, lang: DraftLanguage = "en") => COUNTRY_NAMES[code.toUpperCase()]?.[lang] ?? code;

/** Words, ignoring the stub marker and punctuation. */
export function countWords(text: string): number {
  const t = text.replace(/\[STUB[^\]]*\]/g, " ").trim();
  if (!t) return 0;
  return t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** "45 s read" / "1 min read". */
export function readingTime(words: number): string {
  const s = Math.round((words / WORDS_PER_MINUTE) * 60);
  if (s < 60) return `${Math.max(5, Math.round(s / 5) * 5)} s read`;
  return `${Math.round(s / 60)} min read`;
}
