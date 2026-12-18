/** "This week" rhythm: touches vs goal, meetings booked, replies, streak. */
import { gte, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { weeklyGoal } from "../scoring/feedback";

const DAY = 86_400_000;

export type Weekly = { touches: number; goal: number; meetings: number; replies: number; streak: number; weekStart: string };

/** Monday 00:00 UTC of the week containing `now`. */
export function weekStart(now: Date) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d;
}

/** Consecutive working days, ending today or the last working day, with at least one outbound touch. Pure. */
export function streakOf(touchDays: Set<string>, now: Date): number {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const key = (x: Date) => x.toISOString().slice(0, 10);
  const isWork = (x: Date) => x.getUTCDay() !== 0 && x.getUTCDay() !== 6;
  // Today does not break a streak until it is over.
  while (!isWork(d)) d.setUTCDate(d.getUTCDate() - 1);
  if (!touchDays.has(key(d))) d.setUTCDate(d.getUTCDate() - 1);
  let n = 0;
  for (let i = 0; i < 400; i++) {
    if (!isWork(d)) {
      d.setUTCDate(d.getUTCDate() - 1);
      continue;
    }
    if (!touchDays.has(key(d))) break;
    n++;
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return n;
}

export async function getWeekly(db: Db, now = new Date()): Promise<Weekly> {
  const start = weekStart(now);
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
    if (outbound) days.add(r.at.toISOString().slice(0, 10));
    if (r.at < start) continue;
    if (outbound) touches++;
    else if (r.direction === "inbound") replies++;
  }
  return { touches, goal, meetings: booked[0]?.n ?? 0, replies, streak: streakOf(days, now), weekStart: start.toISOString().slice(0, 10) };
}
