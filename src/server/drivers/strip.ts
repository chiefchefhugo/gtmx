/** The Accounts "What's driving decisions" strip: drivers with matching accounts, nearest date first. */
import { and, eq, gte, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { categoryLabel, daysTo, type DriverConfidence } from "./constants";
import { scopeSql } from "./scope";
import type { Driver } from "./store";

export type StripRow = {
  id: string;
  name: string;
  label: string;
  accounts: number;
  date: string | null;
  /** Whole days from today to the date; null when ongoing. */
  daysAway: number | null;
  phase: string | null;
  confidence: DriverConfidence;
  sourceUrl: string | null;
  lastChecked: string | null;
  description: string | null;
};

/**
 * Pure: drivers plus account counts -> strip rows. Drivers that share a name are phases of
 * one thing, so only the nearest upcoming phase is shown. Dated rows by date (ties: more
 * accounts first), then ongoing drivers by accounts.
 */
export function buildStrip(drivers: Pick<Driver, "id" | "name" | "category" | "categoryLabel" | "date" | "phase" | "confidence" | "sourceUrl" | "lastChecked" | "description">[], counts: Record<string, number>, today: string | Date = new Date()): StripRow[] {
  const best = new Map<string, StripRow>();
  for (const d of drivers) {
    const accounts = counts[d.id] ?? 0;
    if (accounts <= 0) continue;
    const away = daysTo(d.date, today);
    if (away !== null && away < 0) continue;
    const row: StripRow = { id: d.id, name: d.name, label: categoryLabel(d), accounts, date: d.date, daysAway: away, phase: d.phase, confidence: d.confidence, sourceUrl: d.sourceUrl, lastChecked: d.lastChecked, description: d.description };
    const key = d.name.toLowerCase();
    const cur = best.get(key);
    if (!cur || (row.date ?? "9999") < (cur.date ?? "9999")) best.set(key, row);
  }
  return [...best.values()].sort(
    (a, b) => (a.date ?? "9999-12-31").localeCompare(b.date ?? "9999-12-31") || b.accounts - a.accounts || a.name.localeCompare(b.name),
  );
}

/** Accounts per active, upcoming-or-ongoing driver (scope matched in SQL). */
export async function driverAccountCounts(db: Db, today: Date = new Date()): Promise<{ drivers: Driver[]; counts: Record<string, number> }> {
  const t = today.toISOString().slice(0, 10);
  const live = and(eq(S.drivers.active, true), or(isNull(S.drivers.date), gte(S.drivers.date, t)));
  const [drivers, rows] = await Promise.all([
    db.select().from(S.drivers).where(live),
    db
      .select({ id: S.drivers.id, n: sql<number>`count(${S.accounts.id})::int` })
      .from(S.drivers)
      .innerJoin(S.accounts, scopeSql())
      .where(live)
      .groupBy(S.drivers.id),
  ]);
  return { drivers, counts: Object.fromEntries(rows.map((r) => [r.id, r.n])) };
}

export async function driverStrip(db: Db, today: Date = new Date()): Promise<StripRow[]> {
  const { drivers, counts } = await driverAccountCounts(db, today);
  return buildStrip(drivers, counts, today);
}
