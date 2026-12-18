import { sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { MANDATES } from "../mandates/data";
import { buildStrip, type StripRow } from "../mandates/next";

/** Distinct accounts per country, counting the HQ and every subsidiary/branch location. */
export async function accountCountsByCountry(db: Db): Promise<Record<string, number>> {
  const rows = await db
    .select({ country: S.accountLocations.country, n: sql<number>`count(distinct ${S.accountLocations.accountId})::int` })
    .from(S.accountLocations)
    .groupBy(S.accountLocations.country);
  return Object.fromEntries(rows.map((r) => [r.country.toUpperCase(), r.n]));
}

/** The mandate strip: countries with accounts and an upcoming phase, nearest first. */
export async function mandateStrip(db: Db, today: Date = new Date()): Promise<StripRow[]> {
  const known = new Set(MANDATES.map((m) => m.code));
  const counts = await accountCountsByCountry(db);
  return buildStrip(Object.fromEntries(Object.entries(counts).filter(([c]) => known.has(c))), today);
}
