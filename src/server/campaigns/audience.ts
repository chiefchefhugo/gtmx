/**
 * Audience preview: every account a driver (or a custom filter) reaches, the best person at
 * each one, the "why now" line and, for rows left out, the rule that left them out.
 */
import { and, eq, exists, inArray, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import { categoryLabel, daysTo } from "../drivers/constants";
import { whyNowLine } from "../drivers/account";
import { scopeSql } from "../drivers/scope";
import { loadCandidates } from "../scoring/signals";
import { loadFeedback, loadScoreSettings } from "../scoring/feedback";
import { DEFAULT_CONFIG, type ContactSignals } from "../scoring/next";
import { countryLabel, type AudiencePreview, type AudienceRow, type AudienceSpec, type ExclusionCode } from "./constants";
import { pickForAccount, whyNowFor, type RuleConfig } from "./rules";

/** Most accounts one campaign holds. A run sheet longer than this is a list, not a campaign. */
export const AUDIENCE_CAP = 500;

type Acc = { id: string; name: string; hqCountry: string | null };

async function audienceAccounts(db: Db, spec: AudienceSpec): Promise<{ accounts: Acc[]; driver: typeof S.drivers.$inferSelect | null }> {
  const cols = { id: S.accounts.id, name: S.accounts.name, hqCountry: S.accounts.hqCountry };
  const live = inArray(S.accounts.status, ["prospect", "engaged"]);
  if (spec.driverId) {
    const [driver] = await db.select().from(S.drivers).where(eq(S.drivers.id, spec.driverId));
    if (!driver) throw new HttpError(404, "Business driver not found");
    const accounts = await db.select(cols).from(S.accounts).innerJoin(S.drivers, and(eq(S.drivers.id, driver.id), scopeSql())).where(live).orderBy(S.accounts.name).limit(AUDIENCE_CAP + 1);
    return { accounts, driver };
  }
  const f = spec.filter ?? {};
  const where: (SQL | undefined)[] = [f.statuses?.length ? inArray(S.accounts.status, f.statuses) : live];
  const countries = (f.countries ?? []).map((c) => c.toUpperCase()).filter(Boolean);
  if (countries.length) {
    where.push(
      or(
        inArray(S.accounts.hqCountry, countries),
        exists(db.select({ x: sql`1` }).from(S.accountLocations).where(and(eq(S.accountLocations.accountId, S.accounts.id), inArray(S.accountLocations.country, countries)))),
      ),
    );
  }
  const inds = (f.industries ?? []).map((s) => s.trim()).filter(Boolean);
  if (inds.length) where.push(or(...inds.map((i) => sql`${S.accounts.industry} ilike ${`%${i}%`}`)));
  if (f.sizeBands?.length) where.push(inArray(S.accounts.sizeBand, f.sizeBands));
  if (f.ownerIds?.length) where.push(inArray(S.accounts.ownerId, f.ownerIds));
  if (f.starred) where.push(eq(S.accounts.starred, true));
  if (where.length === 1) {
    // An empty filter would be "everyone": ask for at least one narrowing choice.
    throw new HttpError(400, "Choose at least one filter: country, industry, size, owner or starred.");
  }
  const accounts = await db.select(cols).from(S.accounts).where(and(...where)).orderBy(S.accounts.name).limit(AUDIENCE_CAP + 1);
  return { accounts, driver: null };
}

export async function ruleConfig(db: Db): Promise<RuleConfig> {
  const [prefs, fb] = await Promise.all([loadScoreSettings(db), loadFeedback(db)]);
  return {
    ...DEFAULT_CONFIG,
    minGapBusinessDays: prefs.minGapBusinessDays,
    feedback: fb.entries.filter((e) => e.kind === "not_relevant").map((e) => ({ contactId: e.contactId, accountId: e.accountId, features: e.features, at: e.at })),
    recentDays: 14,
  };
}

export async function previewAudience(db: Db, spec: AudienceSpec, now = new Date()): Promise<AudiencePreview> {
  const { accounts: found, driver } = await audienceAccounts(db, spec);
  const capped = found.length > AUDIENCE_CAP;
  const accounts = found.slice(0, AUDIENCE_CAP);
  const ids = accounts.map((a) => a.id);
  const [cfg, candidates, locs] = await Promise.all([
    ruleConfig(db),
    ids.length ? loadCandidates(db, now) : Promise.resolve([] as ContactSignals[]),
    ids.length ? db.select({ accountId: S.accountLocations.accountId, country: S.accountLocations.country, entityName: S.accountLocations.entityName }).from(S.accountLocations).where(inArray(S.accountLocations.accountId, ids)) : Promise.resolve([]),
  ]);
  const inSet = new Set(ids);
  const people = new Map<string, ContactSignals[]>();
  for (const c of candidates) {
    if (!inSet.has(c.accountId)) continue;
    const a = people.get(c.accountId);
    if (a) a.push(c);
    else people.set(c.accountId, [c]);
  }
  const locsBy = new Map<string, { country: string; entityName: string | null }[]>();
  for (const l of locs) {
    const a = locsBy.get(l.accountId);
    if (a) a.push(l);
    else locsBy.set(l.accountId, [l]);
  }
  const filterCountries = (spec.filter?.countries ?? []).map((c) => c.toUpperCase());
  const dDays = driver ? daysTo(driver.date, now) : null;

  const rows: AudienceRow[] = accounts.map((a) => {
    const mine = people.get(a.id) ?? [];
    const p = pickForAccount(mine, now, cfg);
    const l = locsBy.get(a.id) ?? [];
    const scopeCountries = driver?.countries.length ? driver.countries : filterCountries;
    const inScope = scopeCountries.length ? l.filter((x) => scopeCountries.includes(x.country)) : [];
    const country = (scopeCountries.length ? (a.hqCountry && scopeCountries.includes(a.hqCountry) ? a.hqCountry : inScope[0]?.country) : null) ?? a.hqCountry ?? null;
    const driverLine = driver
      ? whyNowLine({
          name: driver.name,
          daysTo: dDays,
          entityNames: [...new Set(inScope.map((x) => x.entityName).filter((x): x is string => !!x))],
          entityCount: driver.countries.length ? Math.max(1, inScope.length) : 0,
        })
      : null;
    return {
      accountId: a.id,
      accountName: a.name,
      country,
      contactId: p.contact?.contactId ?? null,
      contactName: p.contact?.contactName ?? null,
      contactTitle: p.contact?.title ?? null,
      contactReason: p.reason,
      whyNow: whyNowFor(driverLine, p.suggestion),
      score: p.score,
      people: mine.length,
      exclusion: p.exclusion,
    };
  });
  rows.sort((x, y) => Number(!!x.exclusion) - Number(!!y.exclusion) || y.score - x.score || x.accountName.localeCompare(y.accountName));

  const byReason: Partial<Record<ExclusionCode, number>> = {};
  for (const r of rows) if (r.exclusion) byReason[r.exclusion.code] = (byReason[r.exclusion.code] ?? 0) + 1;
  const included = rows.filter((r) => !r.exclusion).length;
  const name = driver ? driver.name : nameForFilter(spec);
  return {
    rows,
    counts: { accounts: rows.length, included, people: rows.reduce((n, r) => n + r.people, 0), excluded: rows.length - included, byReason },
    driver: driver ? { id: driver.id, name: driver.name, label: categoryLabel(driver), date: driver.date, daysAway: dDays } : null,
    name,
    capped,
  };
}

function nameForFilter(spec: AudienceSpec): string {
  const f = spec.filter ?? {};
  const parts = [
    f.countries?.length ? f.countries.map((c) => countryLabel(c)).join(", ") : null,
    f.industries?.length ? f.industries.join(", ") : null,
    f.sizeBands?.length ? `${f.sizeBands.join(", ")} staff` : null,
    f.starred ? "Starred" : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Custom audience";
}
