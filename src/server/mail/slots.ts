import type { Schedule } from "../integrations/m365/types";

export type SlotOptions = {
  durationMin?: number;
  /** Working day in the meeting time zone. */
  dayStart?: string; // "09:00"
  dayEnd?: string; // "17:00"
  timeZone?: string; // where the prospect is; default Europe/Helsinki
  stepMin?: number;
  maxSlots?: number;
  /** Spread slots across different days where possible. */
  onePerDay?: boolean;
  /** Earliest start (default: now + 2h, so nobody is offered a slot in 10 minutes). */
  notBefore?: Date;
};

/** Offset in minutes of `timeZone` from UTC at instant `d`. */
function tzOffsetMin(d: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(d);
  const n = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return Math.round((asUtc - d.getTime()) / 60_000);
}

/** UTC instant for a wall-clock time in a zone (DST-safe for working hours). */
export function zonedTime(y: number, m: number, d: number, hh: number, mm: number, timeZone: string): Date {
  const guess = new Date(Date.UTC(y, m, d, hh, mm));
  const off = tzOffsetMin(guess, timeZone);
  const t = new Date(guess.getTime() - off * 60_000);
  const off2 = tzOffsetMin(t, timeZone);
  return off2 === off ? t : new Date(guess.getTime() - off2 * 60_000);
}

/** First free slots where everyone in `schedules` is free, within working hours on weekdays. */
export function findSlots(schedules: Schedule[], from: Date, to: Date, opts: SlotOptions = {}): { start: Date; end: Date }[] {
  const dur = (opts.durationMin ?? 30) * 60_000;
  const step = (opts.stepMin ?? 30) * 60_000;
  const tz = opts.timeZone ?? "Europe/Helsinki";
  const [sh, sm] = (opts.dayStart ?? "09:00").split(":").map(Number);
  const [eh, em] = (opts.dayEnd ?? "17:00").split(":").map(Number);
  const max = opts.maxSlots ?? 3;
  const notBefore = Math.max(from.getTime(), (opts.notBefore ?? new Date(from.getTime() + 2 * 3_600_000)).getTime());
  const busy = schedules.flatMap((s) => s.busy.map((b) => [Date.parse(b.start), Date.parse(b.end)] as const)).sort((a, b) => a[0] - b[0]);
  const isFree = (s: number, e: number) => !busy.some(([bs, be]) => bs < e && be > s);

  const out: { start: Date; end: Date }[] = [];
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" });
  const seenDays = new Set<string>();
  for (let day = new Date(from.getTime() - 86_400_000); day < to && out.length < max; day = new Date(day.getTime() + 86_400_000)) {
    const p = fmt.formatToParts(day);
    const g = (t: string) => p.find((x) => x.type === t)!.value;
    const wd = g("weekday");
    if (wd === "Sat" || wd === "Sun") continue;
    const key = `${g("year")}-${g("month")}-${g("day")}`;
    if (seenDays.has(key)) continue;
    seenDays.add(key);
    const [y, m, d] = [Number(g("year")), Number(g("month")) - 1, Number(g("day"))];
    const dayStart = zonedTime(y, m, d, sh, sm, tz).getTime();
    const dayEnd = zonedTime(y, m, d, eh, em, tz).getTime();
    for (let s = dayStart; s + dur <= dayEnd; s += step) {
      if (s < notBefore || s + dur > to.getTime()) continue;
      if (isFree(s, s + dur)) {
        out.push({ start: new Date(s), end: new Date(s + dur) });
        if (opts.onePerDay ?? true) break;
        if (out.length >= max) break;
      }
    }
  }
  return out.slice(0, max);
}

/** "Tue 12 Jan, 10:00 (Helsinki)" style labels for drafts. */
export function formatSlot(s: Date, timeZone = "Europe/Helsinki", locale = "en-GB"): string {
  const label = new Intl.DateTimeFormat(locale, { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(s);
  const city = timeZone.split("/").pop()!.replace(/_/g, " ");
  return `${label} (${city} time)`;
}
