/** "This week" rhythm: touches vs goal, meetings booked, replies, streak. */
import { gte, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { weeklyGoal } from "../scoring/feedback";
import { getProfile } from "../auth/profile";
import { OWNER_TZ, addDaysYmd, dayIn, midnightOf, weekdayOf } from "../lib/day";

const DAY = 86_400_000;

export type Weekly = { touches: number; goal: number; meetings: number; replies: number; streak: number; weekStart: string };

/** Monday 00:00 (owner's zone, London by default) of the week containing `now`. review: was UTC. */
export function weekStart(now: Date, tz: string = OWNER_TZ) {
  const today = dayIn(now, tz);
  return midnightOf(addDaysYmd(today, -((weekdayOf(today) + 6) % 7)), tz);
}

/** Consecutive working days, ending today or the last working day, with at least one outbound touch. Pure. Days are local "YYYY-MM-DD". */
export function streakOf(touchDays: Set<string>, now: Date, tz: string = OWNER_TZ): number {
  let d = dayIn(now, tz);
  const isWork = (x: string) => weekdayOf(x) !== 0 && weekdayOf(x) !== 6;
  // Today does not break a streak until it is over.
  while (!isWork(d)) d = addDaysYmd(d, -1);
  if (!touchDays.has(d)) d = addDaysYmd(d, -1);
  let n = 0;
  for (let i = 0; i < 400; i++) {
    if (!isWork(d)) {
      d = addDaysYmd(d, -1);
      continue;
    }
    if (!touchDays.has(d)) break;
    n++;
    d = addDaysYmd(d, -1);
  }
  return n;
}

export async function getWeekly(db: Db, now = new Date()): Promise<Weekly> {
  const tz = (await getProfile(db)).timeZone || OWNER_TZ;
  const start = weekStart(now, tz);
  const since = new Date(now.getTime() - 60 * DAY);
  const [goal, rows, booked] = await Promise.all([
    weeklyGoal(db),
    db
      .select({ at: S.interactions.occurredAt, direction: S.interactions.direction, channel: S.interactions.channel })
      .from(S.interactions)
      .where(gte(S.interactions.occurredAt, since)),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(S.opportunities)
      .where(gte(S.opportunities.createdAt, start)),
  ]);
  let touches = 0;
  let replies = 0;
  const days = new Set<string>();
  for (const r of rows) {
    const outbound = r.direction === "outbound" && r.channel !== "note";
    if (outbound) days.add(dayIn(r.at, tz));
    if (r.at < start) continue;
    if (outbound) touches++;
    else if (r.direction === "inbound") replies++;
  }
  return { touches, goal, meetings: booked[0]?.n ?? 0, replies, streak: streakOf(days, now, tz), weekStart: dayIn(start, tz) };
}
