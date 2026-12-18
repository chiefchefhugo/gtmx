import { and, asc, desc, eq, gte, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";

export type PeriodKind = "2w" | "month" | "custom";
export type Period = { kind: PeriodKind; from: Date; to: Date };

const DAY = 86_400_000;

/** Resolve a period. Custom takes YYYY-MM-DD strings; bad input falls back to the last two weeks. */
export function resolvePeriod(kind: string | undefined, from?: string, to?: string, now = new Date()): Period {
  if (kind === "custom" && from) {
    const f = new Date(`${from}T00:00:00.000Z`);
    const t = to ? new Date(`${to}T23:59:59.999Z`) : now;
    if (!Number.isNaN(f.getTime()) && !Number.isNaN(t.getTime()) && f <= t) return { kind: "custom", from: f, to: t };
  }
  if (kind === "month") return { kind: "month", from: new Date(now.getTime() - 30 * DAY), to: now };
  return { kind: "2w", from: new Date(now.getTime() - 14 * DAY), to: now };
}

export type BriefInteraction = {
  id: string;
  at: string;
  channel: string;
  direction: string;
  subject: string | null;
  summary: string | null;
};
export type BriefOpportunity = {
  id: string;
  stage: string;
  meetingAt: string | null;
  nextStep: string | null;
  updatedAt: string;
  /** Moved or created inside the period. */
  changedInPeriod: boolean;
};
export type BriefRequest = { id: string; title: string; status: string; dueAt: string | null; fromName: string | null };
export type BriefNextStep = { title: string; dueAt: string | null; kind: "task" | "opportunity" };

export type BriefAccount = {
  id: string;
  name: string;
  status: string;
  hqCountry: string | null;
  interactionCount: number;
  interactions: BriefInteraction[];
  opportunities: BriefOpportunity[];
  requests: BriefRequest[];
  nextSteps: BriefNextStep[];
};

export type OwnerBrief = {
  owner: { id: string; name: string; role: string | null };
  period: { kind: PeriodKind; from: string; to: string };
  totalAccounts: number;
  accounts: BriefAccount[];
};

export type OwnerSummary = {
  id: string;
  name: string;
  role: string | null;
  accountCount: number;
  activeAccounts: number;
  interactions: number;
};

/** Owners (anyone who owns accounts, or is a teammate other than me) with account counts and activity in the period. */
export async function listBriefOwners(db: Db, period: Period): Promise<OwnerSummary[]> {
  const [owners, counts, activity] = await Promise.all([
    db.select().from(S.teammates).where(eq(S.teammates.isMe, false)).orderBy(asc(S.teammates.name)),
    db
      .select({ ownerId: S.accounts.ownerId, n: sql<number>`count(*)::int` })
      .from(S.accounts)
      .where(isNotNull(S.accounts.ownerId))
      .groupBy(S.accounts.ownerId),
    db
      .select({ ownerId: S.accounts.ownerId, accounts: sql<number>`count(distinct ${S.accounts.id})::int`, n: sql<number>`count(*)::int` })
      .from(S.interactions)
      .innerJoin(S.accounts, eq(S.accounts.id, S.interactions.accountId))
      .where(and(isNotNull(S.accounts.ownerId), gte(S.interactions.occurredAt, period.from), lte(S.interactions.occurredAt, period.to)))
      .groupBy(S.accounts.ownerId),
  ]);
  return owners
    .map((o) => ({
      id: o.id,
      name: o.name,
      role: o.role,
      accountCount: counts.find((c) => c.ownerId === o.id)?.n ?? 0,
      activeAccounts: activity.find((c) => c.ownerId === o.id)?.accounts ?? 0,
      interactions: activity.find((c) => c.ownerId === o.id)?.n ?? 0,
    }))
    .sort((a, b) => b.accountCount - a.accountCount || a.name.localeCompare(b.name));
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const MAX_INTERACTIONS = 6;

/** The account update brief for one owner: only accounts with something to say in the period or open items. */
export async function getOwnerBrief(db: Db, ownerId: string, period: Period): Promise<OwnerBrief | null> {
  const [owner] = await db.select().from(S.teammates).where(eq(S.teammates.id, ownerId));
  if (!owner) return null;
  const owned = await db.select().from(S.accounts).where(eq(S.accounts.ownerId, ownerId));
  const ids = owned.map((a) => a.id);
  const base = { owner: { id: owner.id, name: owner.name, role: owner.role }, period: { kind: period.kind, from: period.from.toISOString(), to: period.to.toISOString() }, totalAccounts: owned.length };
  if (ids.length === 0) return { ...base, accounts: [] };

  const [ints, opps, tasks] = await Promise.all([
    db
      .select()
      .from(S.interactions)
      .where(and(inArray(S.interactions.accountId, ids), gte(S.interactions.occurredAt, period.from), lte(S.interactions.occurredAt, period.to)))
      .orderBy(desc(S.interactions.occurredAt)),
    db
      .select()
      .from(S.opportunities)
      .where(
        and(
          inArray(S.opportunities.accountId, ids),
          or(
            and(gte(S.opportunities.updatedAt, period.from), lte(S.opportunities.updatedAt, period.to)),
            and(gte(S.opportunities.meetingAt, period.from), lte(S.opportunities.meetingAt, period.to)),
            sql`${S.opportunities.stage} not in ('won','lost')`,
          ),
        ),
      ),
    db
      .select({ t: S.tasks, fromName: S.teammates.name })
      .from(S.tasks)
      .leftJoin(S.teammates, eq(S.teammates.id, S.tasks.fromTeammateId))
      .where(and(inArray(S.tasks.accountId, ids), or(eq(S.tasks.status, "open"), eq(S.tasks.status, "snoozed"), gte(S.tasks.completedAt, period.from))))
      .orderBy(sql`${S.tasks.dueAt} asc nulls last`),
  ]);

  const accounts: BriefAccount[] = [];
  for (const a of owned) {
    const ai = ints.filter((i) => i.accountId === a.id);
    const ao = opps.filter((o) => o.accountId === a.id);
    const at = tasks.filter((t) => t.t.accountId === a.id);
    const requests = at
      .filter((t) => t.t.type === "request" && t.t.fromTeammateId === ownerId)
      .map((t) => ({ id: t.t.id, title: t.t.title, status: t.t.status, dueAt: iso(t.t.dueAt), fromName: t.fromName }));
    const nextSteps: BriefNextStep[] = [
      ...at.filter((t) => t.t.status !== "done" && t.t.type !== "request").map((t) => ({ title: t.t.title, dueAt: iso(t.t.dueAt), kind: "task" as const })),
      ...ao.filter((o) => o.nextStep && o.stage !== "won" && o.stage !== "lost").map((o) => ({ title: o.nextStep as string, dueAt: iso(o.meetingAt), kind: "opportunity" as const })),
    ].sort((x, y) => (x.dueAt ?? "9").localeCompare(y.dueAt ?? "9"));
    const opportunities = ao.map((o) => ({
      id: o.id,
      stage: o.stage,
      meetingAt: iso(o.meetingAt),
      nextStep: o.nextStep,
      updatedAt: o.updatedAt.toISOString(),
      changedInPeriod: o.updatedAt >= period.from && o.updatedAt <= period.to,
    }));
    const hasActivity = ai.length > 0 || opportunities.some((o) => o.changedInPeriod || o.meetingAt) || requests.length > 0;
    if (!hasActivity && nextSteps.length === 0) continue;
    accounts.push({
      id: a.id,
      name: a.name,
      status: a.status,
      hqCountry: a.hqCountry,
      interactionCount: ai.length,
      interactions: ai.slice(0, MAX_INTERACTIONS).map((i) => ({
        id: i.id,
        at: i.occurredAt.toISOString(),
        channel: i.channel,
        direction: i.direction,
        subject: i.subject,
        summary: i.summary,
      })),
      opportunities,
      requests,
      nextSteps,
    });
  }
  // Most active first, then name.
  accounts.sort((x, y) => y.interactionCount - x.interactionCount || x.name.localeCompare(y.name));
  return { ...base, accounts };
}
