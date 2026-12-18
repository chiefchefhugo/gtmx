import { and, asc, eq, gte, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { getSuggestions } from "../scoring/signals";
import { STAGES, type Dashboard, type Stage } from "@/lib/types";

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Everything the Today screen needs, in one round of parallel queries. */
export async function getDashboard(db: Db, now = new Date()): Promise<Dashboard> {
  const endOfToday = new Date(now);
  endOfToday.setUTCHours(23, 59, 59, 999);
  const weekAhead = new Date(now.getTime() + 7 * DAY);

  const ref = {
    accountId: S.accounts.id,
    accountName: S.accounts.name,
    contactName: S.contacts.fullName,
    contactTitle: S.contacts.title,
  };

  const [keyDates, due, requests, meetings, pipelineRows, suggested] = await Promise.all([
    // Key dates: open, from a week ago to 14 days ahead (surfaced two weeks early).
    db
      .select({ kd: S.keyDates, ...ref })
      .from(S.keyDates)
      .innerJoin(S.accounts, eq(S.accounts.id, S.keyDates.accountId))
      .leftJoin(S.contacts, eq(S.contacts.id, S.keyDates.contactId))
      .where(
        and(
          eq(S.keyDates.status, "open"),
          lte(S.keyDates.date, iso(new Date(now.getTime() + 14 * DAY))),
          gte(S.keyDates.date, iso(new Date(now.getTime() - 30 * DAY))),
        ),
      )
      .orderBy(asc(S.keyDates.date))
      .limit(20),
    // Due and overdue: open non-request tasks due by end of today, plus snoozed ones that have woken.
    db
      .select({ t: S.tasks, ...ref })
      .from(S.tasks)
      .leftJoin(S.accounts, eq(S.accounts.id, S.tasks.accountId))
      .leftJoin(S.contacts, eq(S.contacts.id, S.tasks.contactId))
      .where(
        and(
          ne(S.tasks.type, "request"),
          or(
            and(eq(S.tasks.status, "open"), lte(S.tasks.dueAt, endOfToday)),
            and(eq(S.tasks.status, "snoozed"), lte(S.tasks.snoozedUntil, now)),
          ),
        ),
      )
      .orderBy(asc(S.tasks.dueAt))
      .limit(50),
    // Team requests: open request tasks grouped by teammate.
    db
      .select({ t: S.tasks, ...ref, tmId: S.teammates.id, tmName: S.teammates.name })
      .from(S.tasks)
      .innerJoin(S.teammates, eq(S.teammates.id, S.tasks.fromTeammateId))
      .leftJoin(S.accounts, eq(S.accounts.id, S.tasks.accountId))
      .leftJoin(S.contacts, eq(S.contacts.id, S.tasks.contactId))
      .where(and(eq(S.tasks.type, "request"), eq(S.tasks.status, "open")))
      .orderBy(asc(S.teammates.name), asc(S.tasks.dueAt)),
    // Meetings this week (booked, not yet held).
    db
      .select({ o: S.opportunities, ...ref })
      .from(S.opportunities)
      .innerJoin(S.accounts, eq(S.accounts.id, S.opportunities.accountId))
      .leftJoin(S.contacts, eq(S.contacts.id, S.opportunities.contactId))
      .where(and(eq(S.opportunities.stage, "booked"), gte(S.opportunities.meetingAt, new Date(now.getTime() - DAY)), lte(S.opportunities.meetingAt, weekAhead)))
      .orderBy(asc(S.opportunities.meetingAt)),
    db
      .select({ stage: S.opportunities.stage, n: sql<number>`count(*)::int` })
      .from(S.opportunities)
      .groupBy(S.opportunities.stage),
    suggestContacts(db, now, 6),
  ]);

  const pipeline = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const r of pipelineRows) pipeline[r.stage] = r.n;

  const groups = new Map<string, Dashboard["teamRequests"][number]>();
  for (const r of requests) {
    const g = groups.get(r.tmId) ?? { teammate: { id: r.tmId, name: r.tmName }, tasks: [] };
    g.tasks.push({ ...r.t, accountId: r.accountId, accountName: r.accountName, contactName: r.contactName, contactTitle: r.contactTitle });
    groups.set(r.tmId, g);
  }

  const startOfToday = new Date(now);
  startOfToday.setUTCHours(0, 0, 0, 0);

  return {
    keyDates: keyDates.map((r) => ({ ...r.kd, accountId: r.accountId, accountName: r.accountName, contactName: r.contactName, contactTitle: r.contactTitle })),
    due: due.map((r) => ({
      ...r.t,
      accountId: r.accountId,
      accountName: r.accountName,
      contactName: r.contactName,
      contactTitle: r.contactTitle,
      overdue: !!r.t.dueAt && r.t.dueAt < startOfToday,
    })),
    teamRequests: [...groups.values()],
    suggested,
    meetings: meetings.map((r) => ({ ...r.o, accountId: r.accountId, accountName: r.accountName, contactName: r.contactName, contactTitle: r.contactTitle })),
    pipeline,
  };
}

/**
 * Who to contact next. Scoring lives in src/server/scoring (transparent weights,
 * reasons, feedback); this keeps the Dashboard shape the Today screen reads.
 */
export async function suggestContacts(db: Db, now: Date, limit = 5): Promise<Dashboard["suggested"]> {
  const items = await getSuggestions(db, now, limit);
  return items.map((s) => ({
    accountId: s.accountId,
    accountName: s.accountName,
    contactId: s.contactId,
    contactName: s.contactName,
    contactTitle: s.contactTitle,
    signal: s.signal,
    reason: s.reason,
    score: s.score,
    channel: s.channel,
    angle: s.angle,
  }));
}
