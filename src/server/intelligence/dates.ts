/**
 * Key-date extraction from reply text (English and Finnish), deterministic.
 * "come back in January 2027", "tammikuussa 2027", "after the summer", "Q2",
 * "back on 7 January", "7.1.2027", "in two weeks", "ensi vuonna".
 *
 * Every phrase resolves to one ISO date, always the next future occurrence
 * relative to the message date unless a year is given:
 *   month -> the 15th ("early" -> 5th, "late"/"end of" -> 25th)
 *   quarter -> its first day
 *   after the summer -> 15 Aug, autumn -> 15 Sep, spring -> 15 Apr, summer -> 15 Jun
 *   after Christmas / new year -> 7 Jan, next year -> 15 Jan
 */
export type KeyDate = { date: string; phrase: string };

const MONTHS_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTHS_FI = ["tammi", "helmi", "maalis", "huhti", "touko", "kesä", "heinä", "elo", "syys", "loka", "marras", "joulu"];
const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, six: 6, kahden: 2, kolmen: 3, neljän: 4, kuuden: 6, a: 1 };

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const addDays = (ref: Date, n: number) => new Date(ref.getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** Next occurrence of month/day on or after ref (same month counts as this year). */
function nextOccurrence(ref: Date, month: number, day: number, year?: number): string {
  if (year) return iso(year, month, day);
  const y = ref.getUTCFullYear();
  return month < ref.getUTCMonth() ? iso(y + 1, month, day) : iso(y, month, day);
}
/** Strictly future occurrence of month/day. */
function nextFuture(ref: Date, month: number, day: number, year?: number): string {
  if (year) return iso(year, month, day);
  const today = ref.toISOString().slice(0, 10);
  const d = iso(ref.getUTCFullYear(), month, day);
  return d > today ? d : iso(ref.getUTCFullYear() + 1, month, day);
}

function monthIndex(word: string): number {
  const w = word.toLowerCase();
  const fi = MONTHS_FI.findIndex((m) => w.startsWith(m + "kuu"));
  if (fi >= 0) return fi;
  return MONTHS_EN.findIndex((m) => m.slice(0, 3) === w.slice(0, 3));
}

const EN_MONTH = `(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
/** Full names only for bare month phrases ("Jan" is also a first name); May has its own stricter rule. */
const EN_MONTH_FULL = `(?:january|february|march|april|june|july|august|september|october|november|december)`;
const FI_MONTH = `(?:tammi|helmi|maalis|huhti|touko|kesä|heinä|elo|syys|loka|marras|joulu)kuu[a-zäö]*`;
const YEAR = `(20\\d\\d)`;

type Rule = { re: RegExp; resolve: (m: RegExpExecArray, ref: Date) => string | null };

const RULES: Rule[] = [
  // 7.1.2027 / 7.1. (Finnish numeric)
  {
    re: /\b(\d{1,2})\.(\d{1,2})\.(20\d\d)?(?!\d)/giu,
    resolve: (m, ref) => {
      const d = Number(m[1]);
      const mo = Number(m[2]) - 1;
      if (d < 1 || d > 31 || mo < 0 || mo > 11) return null;
      return nextFuture(ref, mo, d, m[3] ? Number(m[3]) : undefined);
    },
  },
  // 7 January (2027) / January 7(th) (2027)
  {
    re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${EN_MONTH})\\b(?:,?\\s+${YEAR})?`, "giu"),
    resolve: (m, ref) => nextFuture(ref, monthIndex(m[2]), Number(m[1]), m[3] ? Number(m[3]) : undefined),
  },
  {
    re: new RegExp(`\\b(${EN_MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+${YEAR})?`, "giu"),
    resolve: (m, ref) => (Number(m[2]) > 31 ? null : nextFuture(ref, monthIndex(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined)),
  },
  // Quarters: Q2, Q2 2027, Q2/2027
  {
    re: /\bQ([1-4])(?:\s*[/-]?\s*(20\d\d))?\b/gu,
    resolve: (m, ref) => nextOccurrenceQuarter(ref, Number(m[1]), m[2] ? Number(m[2]) : undefined),
  },
  // English month phrases, optional early/late/end of, optional year
  {
    re: new RegExp(`\\b(?:(early|beginning of|start of|mid|late|end of)[\\s-]+)?(${EN_MONTH_FULL})\\b(?:\\s+${YEAR})?`, "giu"),
    resolve: (m, ref) => monthPhrase(ref, m[2], m[1], m[3]),
  },
  // "May" only with a cue word or a year, and capitalised ("you may" is not a date)
  {
    re: new RegExp(`\\b(?:(?:in|by|during|until|from)\\s+|(early|mid|late|end of)[\\s-]+)?(May)\\b(?:\\s+${YEAR})?`, "gu"),
    resolve: (m, ref) => (m[0].trim() === "May" ? null : monthPhrase(ref, m[2], m[1], m[3])),
  },
  // Finnish month phrases: tammikuussa (2027), tammikuun alussa / lopussa
  {
    re: new RegExp(`(?<![a-zäö])(${FI_MONTH})(?:\\s+${YEAR})?(?:\\s+(alussa|alkupuolella|puolivälissä|lopussa|loppupuolella))?`, "giu"),
    resolve: (m, ref) => monthPhrase(ref, m[1], fiPart(m[3]), m[2]),
  },
  // Seasons and holidays
  { re: /\bafter (?:the )?summer(?: holidays?)?\b|\bkesän jälkeen\b|\bkesälomien jälkeen\b|\blomien jälkeen\b/giu, resolve: (_m, ref) => nextFuture(ref, 7, 15) },
  { re: /\b(?:in (?:the )?)?autumn\b|\bin (?:the )?fall\b|\bsyksyllä(?!\p{L})/giu, resolve: (_m, ref) => nextFuture(ref, 8, 15) },
  { re: /\bin (?:the )?spring\b|\bkeväällä(?!\p{L})/giu, resolve: (_m, ref) => nextFuture(ref, 3, 15) },
  { re: /\bin (?:the )?summer\b|\bkesällä(?!\p{L})/giu, resolve: (_m, ref) => nextFuture(ref, 5, 15) },
  {
    re: /\bafter (?:christmas|the holidays|new year|the new year)\b|\bjoulun jälkeen\b|\bvuodenvaihteen jälkeen\b|\buuden vuoden jälkeen\b/giu,
    resolve: (_m, ref) => nextFuture(ref, 0, 7),
  },
  { re: /\bnext year\b|\bensi vuonna\b|\bensi vuoden puolella\b/giu, resolve: (_m, ref) => iso(ref.getUTCFullYear() + 1, 0, 15) },
  {
    re: /\bnext month\b|\bensi kuussa\b/giu,
    resolve: (_m, ref) => iso(ref.getUTCFullYear(), ref.getUTCMonth() + 1, 15),
  },
  { re: /\bnext week\b|\bensi viikolla\b/giu, resolve: (_m, ref) => addDays(ref, 7) },
  {
    re: /\bin (a|one|two|three|four|six|\d{1,2}) (week|month)s?\b|\b(kahden|kolmen|neljän|kuuden|\d{1,2}) (viikon|kuukauden) (?:päästä|kuluttua)\b/giu,
    resolve: (m, ref) => {
      const n = m[1] ? (NUM_WORDS[m[1].toLowerCase()] ?? Number(m[1])) : (NUM_WORDS[m[3].toLowerCase()] ?? Number(m[3]));
      const unit = (m[2] ?? m[4]).toLowerCase();
      if (!n || n > 24) return null;
      if (unit.startsWith("week") || unit === "viikon") return addDays(ref, 7 * n);
      return iso(ref.getUTCFullYear(), ref.getUTCMonth() + n, ref.getUTCDate());
    },
  },
];

function fiPart(p: string | undefined): string | undefined {
  if (!p) return undefined;
  if (p.startsWith("alku") || p === "alussa") return "early";
  if (p.startsWith("loppu") || p === "lopussa") return "late";
  return "mid";
}

function monthPhrase(ref: Date, word: string, part: string | undefined, year: string | undefined): string | null {
  const mo = monthIndex(word);
  if (mo < 0) return null;
  const p = part?.toLowerCase();
  const day = !p || p === "mid" ? 15 : p === "early" || p === "beginning of" || p === "start of" ? 5 : 25;
  return nextOccurrence(ref, mo, day, year ? Number(year) : undefined);
}

function nextOccurrenceQuarter(ref: Date, q: number, year?: number): string {
  const month = (q - 1) * 3;
  if (year) return iso(year, month, 1);
  const d = iso(ref.getUTCFullYear(), month, 1);
  return d > ref.toISOString().slice(0, 10) ? d : iso(ref.getUTCFullYear() + 1, month, 1);
}

/**
 * All key dates in the text, in reading order, deduplicated. Overlapping matches
 * keep the most specific rule (rules are ordered specific to general).
 */
export function extractKeyDates(text: string, ref: Date = new Date()): KeyDate[] {
  const taken: [number, number][] = [];
  const found: (KeyDate & { at: number })[] = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    for (let m = rule.re.exec(text); m; m = rule.re.exec(text)) {
      const start = m.index;
      const end = start + m[0].length;
      if (taken.some(([a, b]) => start < b && end > a)) continue;
      const date = rule.resolve(m, ref);
      if (!date || Number.isNaN(Date.parse(date))) continue;
      taken.push([start, end]);
      found.push({ date, phrase: m[0].trim(), at: start });
    }
  }
  const seen = new Set<string>();
  return found
    .sort((a, b) => a.at - b.at)
    .filter((f) => !seen.has(f.date + f.phrase) && seen.add(f.date + f.phrase))
    .map(({ date, phrase }) => ({ date, phrase }));
}
