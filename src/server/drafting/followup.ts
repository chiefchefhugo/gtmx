/**
 * Follow-up date parsing for "Mark as sent": +3 days, +1 week, +2 weeks, or a
 * typed date such as "Jan 2027", "15 Jan 2027", "2027-01-15", "tammikuu 2027".
 * Month-only input resolves to the first Monday of that month (people mean "early in the month").
 * Pure, client-safe: the compose screen previews the resolved date before confirming.
 */
const MONTHS: [RegExp, number][] = [
  [/^(jan|tammi)/, 0],
  [/^(feb|helmi)/, 1],
  [/^(mar|maalis)/, 2],
  [/^(apr|huhti)/, 3],
  [/^(may|touko)/, 4],
  [/^(jun|kesä|kesa)/, 5],
  [/^(jul|heinä|heina)/, 6],
  [/^(aug|elo)/, 7],
  [/^(sep|syys)/, 8],
  [/^(oct|loka)/, 9],
  [/^(nov|marras)/, 10],
  [/^(dec|joulu)/, 11],
];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

function monthOf(word: string): number | null {
  const w = word.toLowerCase();
  for (const [re, m] of MONTHS) if (re.test(w)) return m;
  return null;
}

function firstMonday(y: number, m: number): Date {
  const d = utc(y, m, 1);
  const shift = (8 - d.getUTCDay()) % 7; // 0 when already Monday
  return utc(y, m, 1 + shift);
}

/** Skips Saturday and Sunday forward to Monday. */
export function nextWeekday(d: Date): Date {
  const day = d.getUTCDay();
  if (day === 6) return utc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 2);
  if (day === 0) return utc(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return d;
}

export type FollowUpPreset = "3d" | "1w" | "2w";
export const FOLLOW_UP_PRESETS: { id: FollowUpPreset; label: string; days: number }[] = [
  { id: "3d", label: "+3 days", days: 3 },
  { id: "1w", label: "+1 week", days: 7 },
  { id: "2w", label: "+2 weeks", days: 14 },
];

export function presetDate(preset: FollowUpPreset, now = new Date()): string {
  const days = FOLLOW_UP_PRESETS.find((p) => p.id === preset)!.days;
  const base = utc(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days);
  return iso(nextWeekday(base));
}

/** Parses a typed follow-up date. Returns an ISO date (yyyy-mm-dd) in the future, or null. */
export function parseFollowUp(input: string, now = new Date()): string | null {
  const s = input.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  if (!s) return null;
  const today = utc(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  // Relative: "+3d", "3 days", "2 weeks", "+1w", "1 month"
  const rel = s.match(/^\+?\s*(\d{1,3})\s*(d|day|days|päivä\w*|w|wk|week|weeks|viikko\w*|m|mo|month|months|kuukau\w*)$/);
  if (rel) {
    const n = Number(rel[1]);
    const u = rel[2];
    const d = new Date(today);
    if (/^(d|day|päivä)/.test(u)) d.setUTCDate(d.getUTCDate() + n);
    else if (/^(w|wk|week|viikko)/.test(u)) d.setUTCDate(d.getUTCDate() + 7 * n);
    else d.setUTCMonth(d.getUTCMonth() + n);
    return iso(nextWeekday(d));
  }

  // ISO: 2027-01-15
  const isoM = s.match(/^(20\d\d)-(\d{1,2})-(\d{1,2})$/);
  if (isoM) return valid(utc(Number(isoM[1]), Number(isoM[2]) - 1, Number(isoM[3])), today);

  // Day-first numeric: 15.1.2027 or 15/01/2027
  const num = s.match(/^(\d{1,2})[./](\d{1,2})[./](20\d\d)$/);
  if (num) return valid(utc(Number(num[3]), Number(num[2]) - 1, Number(num[1])), today);

  // "15 jan 2027", "jan 15 2027", "jan 2027", "january", "tammikuu 2027", "tammikuussa"
  const parts = s.split(" ");
  let day: number | null = null;
  let month: number | null = null;
  let year: number | null = null;
  for (const p of parts) {
    if (/^20\d\d$/.test(p)) year = Number(p);
    else if (/^\d{1,2}(st|nd|rd|th|\.)?$/.test(p)) day = Number(p.replace(/\D/g, ""));
    else if (month === null) month = monthOf(p);
  }
  if (month === null) return null;
  if (year === null) {
    year = today.getUTCFullYear();
    const candidate = day ? utc(year, month, day) : utc(year, month + 1, 0);
    if (candidate < today) year++;
  }
  if (day) return valid(utc(year, month, day), today);
  let d = firstMonday(year, month);
  if (d <= today) d = nextWeekday(utc(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1));
  return iso(d);
}

function valid(d: Date, today: Date): string | null {
  if (Number.isNaN(d.getTime()) || d <= today) return null;
  return iso(d);
}
