/**
 * What the campaign chooser offers: drivers with their reach (and any live campaign), and the
 * values of the custom audience filter (countries, industries, owners) as they exist in the data.
 */
import { and, desc, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { driverStrip, type StripRow } from "../drivers/strip";
import { campaignsByDriver, getProgress } from "./store";
import type { CampaignStatus, Progress } from "./constants";

export type DriverChoice = StripRow & { campaign: { id: string; status: CampaignStatus } | null };

export type AudienceOptions = {
  drivers: DriverChoice[];
  countries: { code: string; n: number }[];
  industries: { name: string; n: number }[];
  owners: { id: string; name: string; isMe: boolean }[];
};

const live = inArray(S.accounts.status, ["prospect", "engaged"]);

export async function audienceOptions(db: Db, now = new Date()): Promise<AudienceOptions> {
  const [strip, byDriver, countries, industries, owners] = await Promise.all([
    driverStrip(db, now),
    campaignsByDriver(db),
    db
      .select({ code: S.accounts.hqCountry, n: sql<number>`count(*)::int` })
      .from(S.accounts)
      .where(and(live, isNotNull(S.accounts.hqCountry)))
      .groupBy(S.accounts.hqCountry)
      .orderBy(desc(sql`count(*)`))
      .limit(14),
    db
      .select({ name: S.accounts.industry, n: sql<number>`count(*)::int` })
      .from(S.accounts)
      .where(and(live, isNotNull(S.accounts.industry)))
      .groupBy(S.accounts.industry)
      .orderBy(desc(sql`count(*)`))
      .limit(12),
    db.select({ id: S.teammates.id, name: S.teammates.name, isMe: S.teammates.isMe }).from(S.teammates).orderBy(desc(S.teammates.isMe), S.teammates.name),
  ]);
  return {
    drivers: strip.map((r) => ({ ...r, campaign: byDriver.get(r.id) ?? null })),
    countries: countries.filter((c): c is { code: string; n: number } => !!c.code),
    industries: industries.filter((i): i is { name: string; n: number } => !!i.name),
    owners,
  };
}

export type Nudge =
  | { kind: "start"; driver: StripRow }
  | { kind: "running"; driver: StripRow; campaignId: string; status: CampaignStatus; progress: Progress }
  | null;

/** Today: the nearest driver 30 days away or less, as a campaign to start or one already running. */
export async function campaignNudge(db: Db, now = new Date()): Promise<Nudge> {
  const strip = await driverStrip(db, now);
  const near = strip.find((r) => r.daysAway !== null && r.daysAway >= 0 && r.daysAway <= 30);
  if (!near) return null;
  const live = (await campaignsByDriver(db)).get(near.id);
  if (!live) return { kind: "start", driver: near };
  return { kind: "running", driver: near, campaignId: live.id, status: live.status, progress: await getProgress(db, live.id) };
}
