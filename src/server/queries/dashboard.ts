import { and, asc, eq, gte, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { getSuggestions } from "../scoring/signals";
import { getNoReply } from "../followups/noreply";
import { listReview } from "../mail/review";
import { hadHiddenText } from "../security/inbound";
import { STAGES, type Dashboard, type Stage } from "@/lib/types";
import { addDaysYmd, dayIn, midnightOf, startOfDayIn } from "../lib/day";

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Everything the Today screen needs, in one round of parallel queries.
 * review: `suggestions: false` skips the ranked "who to contact" list (it scores every contact, about 0.5 s at
 * 3,000 accounts); the app shell only needs the badge counts on every navigation.
 */
export async function getDashboard(db: Db, now = new Date(), opts: { suggestions?: boolean } = {}): Promise<Dashboard> {
  // review: "today" is the owner's London day, not the server's UTC day.
  const startOfToday = startOfDayIn(now);
  const endOfToday = new Date(midnightOf(addDaysYmd(dayIn(now), 1)).getTime() - 1);
  const weekAhead = new Date(now.getTime() + 7 * DAY);

  const ref = {
    accountId: S.accounts.id,
    accountName: S.accounts.name,
    contactName: S.contacts.fullName,
    contactTitle: S.contacts.title,
  };

  const [keyDates, due, requests, meetings, pipelineRows, suggested, noReply, review] = await Promise.all([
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
          // stream: inbound. Follow-ups that mail sync created for a sent email show as "No reply" instead.
          or(ne(S.tasks.source, "auto"), ne(S.tasks.type, "follow_up"), isNull(S.tasks.linkedInteractionId)),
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
    opts.suggestions === false ? Promise.resolve([] as Dashboard["suggested"]) : suggestContacts(db, now, 6),
    getNoReply(db, now, { limit: 20 }),
    listReview(db, 20),
  ]);

  const pipeline = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const r of pipelineRows) pipeline[r.stage] = r.n;

  const groups = new Map<string, Dashboard["teamRequests"][number]>();
  for (const r of requests) {
    const g = groups.get(r.tmId) ?? { teammate: { id: r.tmId, name: r.tmName }, tasks: [] };
    g.tasks.push({ ...r.t, accountId: r.accountId, accountName: r.accountName, contactName: r.contactName, contactTitle: r.contactTitle });
    groups.set(r.tmId, g);
  }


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
    noReply: noReply.map(({ gap: _gap, ...n }) => n),
    review: review.map((r) => ({
      id: r.id,
      accountId: r.accountId,
      accountName: r.accountName,
      subject: r.subject,
      occurredAt: r.occurredAt,
      reason: r.reviewReason ?? (r.accountId ? "Check the classification" : "No matching account"),
      suspicious: !!r.inboundSecurity?.suspicious,
      hiddenRemoved: hadHiddenText(r.inboundSecurity),
      proposals: (r.inboundSecurity?.proposals ?? []).filter((p) => (p.status ?? "pending") === "pending").map(({ field, value, reason }) => ({ field, value, reason })),
    })),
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
