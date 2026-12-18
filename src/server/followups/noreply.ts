/**
 * No-reply reminders (critic S-2). A thread whose latest message is the seller's own email,
 * with no reply after N business days (London calendar, weekends skipped), shows on Today as
 * "No reply". The follow-up draft is written only when the user opens it (never in advance),
 * so no AI credit is spent on reminders nobody acts on.
 *
 * Thread = Graph conversationId, or "c:<contactId>" when the email has none (e.g. "Mark as sent").
 */
import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";

const DAY = 86_400_000;
export const NO_REPLY_KEY = "followups.noReplyDays";
export const NO_REPLY_DEFAULT = 5;
/** Older unanswered emails are history, not reminders. */
const LOOKBACK_DAYS = 60;

// ---------------------------------------------------------------- London business days

const londonDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });
/** The calendar day in London, as yyyy-mm-dd. */
export const londonDate = (d: Date) => londonDay.format(d);

/** Weekdays after `from`'s London day up to and including `to`'s London day. Sent Friday, Monday is 1. */
export function londonBusinessDaysBetween(from: Date, to: Date): number {
  const a = Date.parse(`${londonDate(from)}T00:00:00Z`);
  const b = Date.parse(`${londonDate(to)}T00:00:00Z`);
  let n = 0;
  for (let t = a + DAY; t <= b; t += DAY) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

// ---------------------------------------------------------------- settings

export async function getNoReplyDays(db: Db): Promise<number> {
  const [row] = await db.select().from(S.appSettings).where(eq(S.appSettings.key, NO_REPLY_KEY));
  const v = Number(row?.value);
  return Number.isInteger(v) && v >= 1 && v <= 30 ? v : NO_REPLY_DEFAULT;
}

export async function setNoReplyDays(db: Db, days: number): Promise<number> {
  const v = Math.min(30, Math.max(1, Math.round(days)));
  await db.insert(S.appSettings).values({ key: NO_REPLY_KEY, value: v }).onConflictDoUpdate({ target: S.appSettings.key, set: { value: v, updatedAt: new Date() } });
  return v;
}

// ---------------------------------------------------------------- detection

export type NoReplyItem = {
  threadKey: string;
  interactionId: string;
  accountId: string;
  accountName: string;
  contactId: string;
  contactName: string;
  contactTitle: string | null;
  subject: string | null;
  sentAt: Date;
  /** London business days since it was sent. */
  businessDays: number;
  /** The gap that applied (account override or global default). */
  gap: number;
};

export const threadKeyOf = (conversationId: string | null, contactId: string) => conversationId || `c:${contactId}`;

/** Every thread waiting on a reply past its gap, oldest first. */
export async function getNoReply(db: Db, now = new Date(), opts: { limit?: number } = {}): Promise<NoReplyItem[]> {
  const since = new Date(now.getTime() - LOOKBACK_DAYS * DAY);
  const [outs, ins, globalGap] = await Promise.all([
    db
      .select({
        id: S.interactions.id,
        accountId: S.interactions.accountId,
        conversationId: S.interactions.conversationId,
        occurredAt: S.interactions.occurredAt,
        subject: S.interactions.subject,
        contactId: S.interactionContacts.contactId,
      })
      .from(S.interactions)
      .innerJoin(S.interactionContacts, eq(S.interactionContacts.interactionId, S.interactions.id))
      .where(and(eq(S.interactions.direction, "outbound"), eq(S.interactions.channel, "email"), isNotNull(S.interactions.accountId), gte(S.interactions.occurredAt, since))),
    db
      .select({
        conversationId: S.interactions.conversationId,
        occurredAt: S.interactions.occurredAt,
        category: S.interactions.category,
        accountId: S.interactions.accountId,
        contactId: S.interactionContacts.contactId,
      })
      .from(S.interactions)
      .leftJoin(S.interactionContacts, eq(S.interactionContacts.interactionId, S.interactions.id))
      .where(and(eq(S.interactions.direction, "inbound"), gte(S.interactions.occurredAt, since))),
    getNoReplyDays(db),
  ]);
  if (!outs.length) return [];

  // Latest outbound per thread, and per contact (a newer email to the same person supersedes).
  const latestByThread = new Map<string, (typeof outs)[number]>();
  const latestByContact = new Map<string, number>();
  for (const o of outs) {
    const key = threadKeyOf(o.conversationId, o.contactId);
    const cur = latestByThread.get(key);
    if (!cur || o.occurredAt > cur.occurredAt) latestByThread.set(key, o);
    latestByContact.set(o.contactId, Math.max(latestByContact.get(o.contactId) ?? 0, o.occurredAt.getTime()));
  }
  const candidates = [...latestByThread.entries()].filter(([, o]) => o.occurredAt.getTime() >= (latestByContact.get(o.contactId) ?? 0));
  if (!candidates.length) return [];

  const contactIds = [...new Set(candidates.map(([, o]) => o.contactId))];
  const accountIds = [...new Set(candidates.map(([, o]) => o.accountId!))];
  const keys = candidates.map(([k]) => k);
  const today = londonDate(now);
  const [contacts, accounts, keyDates, opps, reminders] = await Promise.all([
    db.select().from(S.contacts).where(inArray(S.contacts.id, contactIds)),
    db.select({ id: S.accounts.id, name: S.accounts.name, noReplyDays: S.accounts.noReplyDays, status: S.accounts.status }).from(S.accounts).where(inArray(S.accounts.id, accountIds)),
    db
      .select({ contactId: S.keyDates.contactId })
      .from(S.keyDates)
      .where(and(eq(S.keyDates.status, "open"), gte(S.keyDates.date, today), inArray(S.keyDates.contactId, contactIds))),
    db
      .select({ accountId: S.opportunities.accountId, stage: S.opportunities.stage })
      .from(S.opportunities)
      .where(inArray(S.opportunities.accountId, accountIds))
      .orderBy(desc(S.opportunities.updatedAt)),
    db.select().from(S.followupReminders).where(inArray(S.followupReminders.threadKey, keys)),
  ]);
  const contactBy = new Map(contacts.map((c) => [c.id, c]));
  const accountBy = new Map(accounts.map((a) => [a.id, a]));
  const withKeyDate = new Set(keyDates.map((k) => k.contactId));
  const latestOpp = new Map<string, string>();
  for (const o of opps) if (!latestOpp.has(o.accountId)) latestOpp.set(o.accountId, o.stage);
  const reminderBy = new Map(reminders.map((r) => [r.threadKey, r]));
  // Newest inbound category per contact (not now / unsubscribe hold reminders).
  const lastInbound = new Map<string, { at: number; category: string | null }>();
  for (const i of ins) {
    if (!i.contactId) continue;
    const cur = lastInbound.get(i.contactId);
    if (!cur || i.occurredAt.getTime() > cur.at) lastInbound.set(i.contactId, { at: i.occurredAt.getTime(), category: i.category });
  }

  const items: NoReplyItem[] = [];
  for (const [threadKey, o] of candidates) {
    const c = contactBy.get(o.contactId);
    const a = accountBy.get(o.accountId!);
    if (!c || !a) continue;
    if (c.doNotContact || c.status !== "active") continue;
    if (a.status === "customer" || a.status === "disqualified" || a.status === "paused") continue;
    const li = lastInbound.get(c.id);
    if (li && (li.category === "unsubscribe" || li.category === "not_now")) continue;
    if (withKeyDate.has(c.id)) continue;
    const stage = latestOpp.get(a.id);
    if (stage === "won" || stage === "lost") continue;
    // A reply (in the thread, or from the person) after our email clears it. Out-of-office does not.
    const replied = ins.some(
      (i) => i.occurredAt > o.occurredAt && i.category !== "out_of_office" && ((o.conversationId && i.conversationId === o.conversationId) || i.contactId === c.id),
    );
    if (replied) continue;
    const r = reminderBy.get(threadKey);
    if (r?.stoppedAt) continue;
    if (r?.snoozedUntil && r.snoozedUntil > now && (!r.interactionId || r.interactionId === o.id)) continue;
    const gap = a.noReplyDays ?? globalGap;
    const businessDays = londonBusinessDaysBetween(o.occurredAt, now);
    if (businessDays < gap) continue;
    items.push({
      threadKey,
      interactionId: o.id,
      accountId: a.id,
      accountName: a.name,
      contactId: c.id,
      contactName: c.fullName,
      contactTitle: c.title,
      subject: o.subject,
      sentAt: o.occurredAt,
      businessDays,
      gap,
    });
  }
  items.sort((x, y) => x.sentAt.getTime() - y.sentAt.getTime() || x.contactName.localeCompare(y.contactName));
  return opts.limit ? items.slice(0, opts.limit) : items;
}

/** Contacts with a No reply reminder due, for the next-best-move score. */
export async function noReplyByContact(db: Db, now = new Date()): Promise<Map<string, { businessDays: number; subject: string | null }>> {
  const items = await getNoReply(db, now);
  return new Map(items.map((i) => [i.contactId, { businessDays: i.businessDays, subject: i.subject }]));
}

// ---------------------------------------------------------------- snooze / stop

export async function snoozeNoReply(db: Db, threadKey: string, interactionId: string | null, days = 3, now = new Date()) {
  const until = new Date(now.getTime() + Math.min(Math.max(days, 1), 60) * DAY);
  await db
    .insert(S.followupReminders)
    .values({ threadKey, interactionId, snoozedUntil: until })
    .onConflictDoUpdate({ target: S.followupReminders.threadKey, set: { interactionId, snoozedUntil: until, updatedAt: now } });
  return until;
}

export async function stopNoReply(db: Db, threadKey: string, interactionId: string | null, now = new Date()) {
  await db
    .insert(S.followupReminders)
    .values({ threadKey, interactionId, stoppedAt: now })
    .onConflictDoUpdate({ target: S.followupReminders.threadKey, set: { stoppedAt: now, updatedAt: now } });
}

/** Undo for snooze and stop. */
export async function resumeNoReply(db: Db, threadKey: string) {
  await db.update(S.followupReminders).set({ snoozedUntil: null, stoppedAt: null, updatedAt: sql`now()` }).where(eq(S.followupReminders.threadKey, threadKey));
}
