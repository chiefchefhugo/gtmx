/**
 * The one reading path for "why now" on an account: generic business drivers whose scope
 * matches the account, plus the account's own triggers (news, a job change, funding).
 */
import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { categoryLabel, daysTo, relDays, type DriverCategory, type DriverConfidence } from "./constants";
import { entityCountSql, scopeSql } from "./scope";

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export type AccountDriver = {
  kind: "driver" | "trigger";
  id: string;
  name: string;
  /** Driver category, or the trigger type (news, job_change, funding, other). */
  category: DriverCategory | "news" | "job_change" | "funding" | "mandate";
  /** Micro label, e.g. "Regulation", "E-invoicing mandate", "News". */
  label: string;
  description: string | null;
  phase: string | null;
  date: string | null;
  /** Whole days to the date (negative when past), null when ongoing. */
  daysTo: number | null;
  sourceUrl: string | null;
  confidence: DriverConfidence;
  lastChecked: string | null;
  /** Account countries inside the driver's scope. */
  countries: string[];
  /** Named entities in those countries, if known. */
  entityNames: string[];
  entityCount: number;
  /** One line: "Poland KSeF in 14 days · 2 entities". */
  whyNow: string;
};

const TRIGGER_LABEL: Record<string, string> = { news: "News", job_change: "Job change", funding: "Funding", other: "Event", mandate: "Event" };

/** "Poland KSeF in 14 days · Example Sp. z o.o." */
export function whyNowLine(d: { name: string; daysTo: number | null; entityNames?: string[]; entityCount?: number; kind?: "driver" | "trigger" }): string {
  const when = d.daysTo === null ? (d.kind === "trigger" ? "" : " · ongoing") : ` ${relDays(d.daysTo)}`;
  const n = d.entityCount ?? 0;
  const ent = n > 1 ? ` · ${n} entities` : d.entityNames?.[0] ? ` · ${d.entityNames[0]}` : "";
  return `${d.name}${when}${ent}`;
}

export type AccountDriverOptions = {
  now?: Date;
  /** Include dated drivers that started up to this many days ago (default 0: upcoming and ongoing only). */
  pastDays?: number;
  /** Ignore dated drivers further out than this (default: no limit). */
  horizonDays?: number;
  /** Account triggers from the last N days (default 90). */
  triggerDays?: number;
};

/** Drivers and triggers for one account, most pressing first. */
export async function getAccountDrivers(db: Db, accountId: string, o: AccountDriverOptions = {}): Promise<AccountDriver[]> {
  const now = o.now ?? new Date();
  const from = iso(new Date(now.getTime() - (o.pastDays ?? 0) * DAY));
  const to = o.horizonDays != null ? iso(new Date(now.getTime() + o.horizonDays * DAY)) : null;
  const triggerFrom = iso(new Date(now.getTime() - (o.triggerDays ?? 90) * DAY));

  const [driverRows, locs] = await Promise.all([
    db
      .select({ d: S.drivers, entityCount: entityCountSql() })
      .from(S.drivers)
      .innerJoin(S.accounts, and(eq(S.accounts.id, accountId), scopeSql()))
      .where(
        and(
          eq(S.drivers.active, true),
          or(isNull(S.drivers.date), and(gte(S.drivers.date, from), to ? sql`${S.drivers.date} <= ${to}` : undefined)),
        ),
      ),
    db.select({ country: S.accountLocations.country, entityName: S.accountLocations.entityName }).from(S.accountLocations).where(eq(S.accountLocations.accountId, accountId)),
  ]);
  const countries = [...new Set(locs.map((l) => l.country))];

  const triggerRows = await db
    .select()
    .from(S.triggers)
    .where(
      and(
        or(
          eq(S.triggers.accountId, accountId),
          countries.length
            ? and(isNull(S.triggers.accountId), inArray(S.triggers.country, countries), inArray(S.triggers.type, ["news", "job_change", "funding", "other"]))
            : undefined,
        ),
        or(gte(S.triggers.date, triggerFrom), and(isNull(S.triggers.date), gte(S.triggers.createdAt, new Date(triggerFrom)))),
      ),
    )
    .orderBy(desc(S.triggers.date))
    .limit(10);

  const out: AccountDriver[] = driverRows.map(({ d, entityCount }) => {
    const inScope = d.countries.length ? locs.filter((l) => d.countries.includes(l.country)) : [];
    const entityNames = [...new Set(inScope.map((l) => l.entityName).filter((x): x is string => !!x))];
    const dt = daysTo(d.date, now);
    const count = d.countries.length ? Math.max(1, inScope.length) : entityCount;
    return {
      kind: "driver",
      id: d.id,
      name: d.name,
      category: d.category,
      label: categoryLabel(d),
      description: d.description,
      phase: d.phase,
      date: d.date,
      daysTo: dt,
      sourceUrl: d.sourceUrl,
      confidence: d.confidence,
      lastChecked: d.lastChecked,
      countries: d.countries.filter((c) => countries.includes(c)),
      entityNames,
      entityCount: count,
      whyNow: whyNowLine({ name: d.name, daysTo: dt, entityNames, entityCount: d.countries.length ? count : 0 }),
    };
  });

  for (const t of triggerRows) {
    const dt = daysTo(t.date, now);
    out.push({
      kind: "trigger",
      id: t.id,
      name: t.title,
      category: t.type,
      label: TRIGGER_LABEL[t.type] ?? "Event",
      description: t.description,
      phase: null,
      date: t.date,
      daysTo: dt,
      sourceUrl: t.sourceUrl,
      confidence: "confirmed",
      lastChecked: null,
      countries: t.country ? [t.country] : [],
      entityNames: [],
      entityCount: 1,
      whyNow: whyNowLine({ name: t.title, daysTo: dt, kind: "trigger" }),
    });
  }

  // Most pressing first: the nearest dated event either side of today, ongoing drivers last.
  const key = (x: AccountDriver) => (x.daysTo === null ? (x.kind === "trigger" ? 45 : 100_000) : x.daysTo < 0 ? -x.daysTo * 2 : x.daysTo);
  return out.sort((a, b) => key(a) - key(b) || a.name.localeCompare(b.name));
}

/** Upcoming dated drivers only, one per name (the nearest phase), for briefs and drafts. */
export const nextDated = (xs: AccountDriver[]) => {
  const seen = new Set<string>();
  return xs
    .filter((x) => x.kind === "driver" && x.daysTo !== null && x.daysTo >= 0)
    .sort((a, b) => a.daysTo! - b.daysTo!)
    .filter((x) => !seen.has(x.name) && !!seen.add(x.name));
};

export type DriverMatch = {
  accountId: string;
  driverId: string;
  name: string;
  category: DriverCategory;
  label: string;
  date: string | null;
  phase: string | null;
  countries: string[];
  entityCount: number;
};

/** Every (account, driver) match for many accounts at once, for scoring. Dated drivers from today to the horizon, plus ongoing ones. */
export async function driverMatches(db: Db, now: Date, horizonDays = 400, accountStatuses: ("prospect" | "engaged" | "customer" | "paused" | "disqualified")[] = ["prospect", "engaged"]): Promise<DriverMatch[]> {
  const rows = await db
    .select({ accountId: S.accounts.id, d: S.drivers, entityCount: entityCountSql() })
    .from(S.drivers)
    .innerJoin(S.accounts, and(inArray(S.accounts.status, accountStatuses), scopeSql()))
    .where(
      and(
        eq(S.drivers.active, true),
        or(isNull(S.drivers.date), and(gte(S.drivers.date, iso(now)), sql`${S.drivers.date} <= ${iso(new Date(now.getTime() + horizonDays * DAY))}`)),
      ),
    );
  return rows.map(({ accountId, d, entityCount }) => ({
    accountId,
    driverId: d.id,
    name: d.name,
    category: d.category,
    label: categoryLabel(d),
    date: d.date,
    phase: d.phase,
    countries: d.countries,
    entityCount: d.countries.length ? entityCount : 1,
  }));
}
