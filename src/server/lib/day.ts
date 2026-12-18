/**
 * review stream: calendar days in the owner's time zone (default Europe/London).
 * The server runs in UTC (Vercel), so `toISOString().slice(0, 10)` is the wrong day for the first hour
 * after midnight during British Summer Time. Use these where a "day" means the owner's day.
 */
export const OWNER_TZ = "Europe/London";

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    fmtCache.set(tz, f);
  }
  return f;
}

function parts(d: Date, tz: string) {
  const p = fmt(tz).formatToParts(d);
  const n = (t: string) => Number(p.find((x) => x.type === t)!.value);
  return { y: n("year"), m: n("month"), d: n("day"), hh: n("hour"), mm: n("minute"), ss: n("second") };
}

/** "YYYY-MM-DD" of the instant in the zone. */
export function dayIn(d: Date, tz: string = OWNER_TZ): string {
  const p = parts(d, tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** Offset of the zone from UTC at the instant, in ms. */
function offsetMs(d: Date, tz: string): number {
  const p = parts(d, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) - Math.floor(d.getTime() / 1000) * 1000;
}

/** The instant of local midnight on the zone's calendar day `ymd` ("YYYY-MM-DD"). */
export function midnightOf(ymd: string, tz: string = OWNER_TZ): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const off = offsetMs(new Date(guess), tz);
  const t = guess - off;
  const off2 = offsetMs(new Date(t), tz);
  return new Date(off2 === off ? t : guess - off2);
}

/** Local midnight of the day containing the instant. */
export const startOfDayIn = (d: Date, tz: string = OWNER_TZ): Date => midnightOf(dayIn(d, tz), tz);

/** "YYYY-MM-DD" n calendar days after `ymd` (pure date arithmetic, no zone). */
export function addDaysYmd(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 0 = Sunday ... 6 = Saturday, for a "YYYY-MM-DD". */
export function weekdayOf(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
