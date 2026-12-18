/**
 * Finnish forms of the places and months the simulated writer names, so Finnish text never needs
 * to inflect a free string. Case ids: gen (-n), ine (-ssa), ela (-sta), ill (-an/-in), ade (-lla), all (-lle).
 */
export type Cases = { nom: string; gen: string; ine: string; ela: string; ill: string };
export type Place = { en: string; code?: string } & Cases;

const P = (en: string, code: string | undefined, nom: string, gen: string, ine: string, ela: string, ill: string): Place => ({ en, code, nom, gen, ine, ela, ill });

export const PLACES: Place[] = [
  P("Finland", "FI", "Suomi", "Suomen", "Suomessa", "Suomesta", "Suomeen"),
  P("Sweden", "SE", "Ruotsi", "Ruotsin", "Ruotsissa", "Ruotsista", "Ruotsiin"),
  P("Norway", "NO", "Norja", "Norjan", "Norjassa", "Norjasta", "Norjaan"),
  P("Denmark", "DK", "Tanska", "Tanskan", "Tanskassa", "Tanskasta", "Tanskaan"),
  P("Estonia", "EE", "Viro", "Viron", "Virossa", "Virosta", "Viroon"),
  P("Latvia", "LV", "Latvia", "Latvian", "Latviassa", "Latviasta", "Latviaan"),
  P("Lithuania", "LT", "Liettua", "Liettuan", "Liettuassa", "Liettuasta", "Liettuaan"),
  P("Germany", "DE", "Saksa", "Saksan", "Saksassa", "Saksasta", "Saksaan"),
  P("Poland", "PL", "Puola", "Puolan", "Puolassa", "Puolasta", "Puolaan"),
  P("France", "FR", "Ranska", "Ranskan", "Ranskassa", "Ranskasta", "Ranskaan"),
  P("Belgium", "BE", "Belgia", "Belgian", "Belgiassa", "Belgiasta", "Belgiaan"),
  P("the Netherlands", "NL", "Alankomaat", "Alankomaiden", "Alankomaissa", "Alankomaista", "Alankomaihin"),
  P("Spain", "ES", "Espanja", "Espanjan", "Espanjassa", "Espanjasta", "Espanjaan"),
  P("Italy", "IT", "Italia", "Italian", "Italiassa", "Italiasta", "Italiaan"),
  P("Croatia", "HR", "Kroatia", "Kroatian", "Kroatiassa", "Kroatiasta", "Kroatiaan"),
  P("Greece", "GR", "Kreikka", "Kreikan", "Kreikassa", "Kreikasta", "Kreikkaan"),
  P("Romania", "RO", "Romania", "Romanian", "Romaniassa", "Romaniasta", "Romaniaan"),
  P("the UK", "GB", "Britannia", "Britannian", "Britanniassa", "Britanniasta", "Britanniaan"),
  P("the US", "US", "Yhdysvallat", "Yhdysvaltojen", "Yhdysvalloissa", "Yhdysvalloista", "Yhdysvaltoihin"),
  // cities
  P("Tallinn", undefined, "Tallinna", "Tallinnan", "Tallinnassa", "Tallinnasta", "Tallinnaan"),
  P("Gothenburg", undefined, "Göteborg", "Göteborgin", "Göteborgissa", "Göteborgista", "Göteborgiin"),
  P("Warsaw", undefined, "Varsova", "Varsovan", "Varsovassa", "Varsovasta", "Varsovaan"),
  P("Hamburg", undefined, "Hampuri", "Hampurin", "Hampurissa", "Hampurista", "Hampuriin"),
  P("Riga", undefined, "Riika", "Riikan", "Riikassa", "Riikasta", "Riikaan"),
  P("Malmö", undefined, "Malmö", "Malmön", "Malmössä", "Malmöstä", "Malmöön"),
  P("Oslo", undefined, "Oslo", "Oslon", "Oslossa", "Oslosta", "Osloon"),
  P("Gdańsk", undefined, "Gdańsk", "Gdańskin", "Gdańskissa", "Gdańskista", "Gdańskiin"),
  P("Tampere", undefined, "Tampere", "Tampereen", "Tampereella", "Tampereelta", "Tampereelle"),
  P("Oulu", undefined, "Oulu", "Oulun", "Oulussa", "Oulusta", "Ouluun"),
  P("Turku", undefined, "Turku", "Turun", "Turussa", "Turusta", "Turkuun"),
  P("Vilnius", undefined, "Vilna", "Vilnan", "Vilnassa", "Vilnasta", "Vilnaan"),
  P("Kotka", undefined, "Kotka", "Kotkan", "Kotkassa", "Kotkasta", "Kotkaan"),
  P("Vaasa", undefined, "Vaasa", "Vaasan", "Vaasassa", "Vaasasta", "Vaasaan"),
];

const byKey = new Map<string, Place>();
for (const p of PLACES) {
  byKey.set(p.en.toLowerCase(), p);
  byKey.set(p.en.toLowerCase().replace(/^the /, ""), p);
  if (p.code) byKey.set(p.code.toLowerCase(), p);
}
export const findPlace = (s: string): Place | null => byKey.get(s.trim().toLowerCase()) ?? null;

/** Month names: en, nominative-free forms we need in Finnish. */
const MONTHS: { en: string; part: string; ine: string; gen: string }[] = [
  { en: "January", part: "tammikuuta", ine: "tammikuussa", gen: "tammikuun" },
  { en: "February", part: "helmikuuta", ine: "helmikuussa", gen: "helmikuun" },
  { en: "March", part: "maaliskuuta", ine: "maaliskuussa", gen: "maaliskuun" },
  { en: "April", part: "huhtikuuta", ine: "huhtikuussa", gen: "huhtikuun" },
  { en: "May", part: "toukokuuta", ine: "toukokuussa", gen: "toukokuun" },
  { en: "June", part: "kesäkuuta", ine: "kesäkuussa", gen: "kesäkuun" },
  { en: "July", part: "heinäkuuta", ine: "heinäkuussa", gen: "heinäkuun" },
  { en: "August", part: "elokuuta", ine: "elokuussa", gen: "elokuun" },
  { en: "September", part: "syyskuuta", ine: "syyskuussa", gen: "syyskuun" },
  { en: "October", part: "lokakuuta", ine: "lokakuussa", gen: "lokakuun" },
  { en: "November", part: "marraskuuta", ine: "marraskuussa", gen: "marraskuun" },
  { en: "December", part: "joulukuuta", ine: "joulukuussa", gen: "joulukuun" },
];
export const MONTH_NAMES_EN = MONTHS.map((m) => m.en);
export const monthByIndex = (i: number) => MONTHS[((i % 12) + 12) % 12];
export const findMonth = (s: string) => MONTHS.find((m) => m.en.toLowerCase() === s.trim().toLowerCase()) ?? null;

/** "1 January 2027" / "1. tammikuuta 2027" from an ISO date. */
export function longDate(iso: string, fi: boolean): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  const m = monthByIndex(d.getUTCMonth());
  return fi ? `${d.getUTCDate()}. ${m.part} ${d.getUTCFullYear()}` : `${d.getUTCDate()} ${m.en} ${d.getUTCFullYear()}`;
}
/** "March" / "maaliskuussa" from an ISO date. */
export function monthPhrase(iso: string, fi: boolean): string {
  const m = monthByIndex(new Date(`${iso.slice(0, 10)}T12:00:00Z`).getUTCMonth());
  return fi ? m.ine : m.en;
}

const QUARTERS_FI = ["ensimmäiselle", "toiselle", "kolmannelle", "neljännelle"];
export const quarterFi = (q: string) => QUARTERS_FI[Number(q.replace(/\D/g, "")) - 1] ?? "";
