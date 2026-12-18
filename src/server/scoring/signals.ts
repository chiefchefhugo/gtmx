import { and, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { driverMatches } from "../drivers/account";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { DEFAULT_CONFIG, featuresOf, rankSuggestions, type ContactSignals, type Feedback, type ScoreConfig, type Suggestion } from "./next";
import { loadFeedback, loadScoreSettings, recordFeedback } from "./feedback";
import { noReplyByContact } from "../followups/noreply";

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Postgres aggregates come back as text ("2026-12-01 10:00:00+00") or Date depending on the driver. */
const ts = (v: unknown): Date | null => {
  if (!v) return null;
  if (v instanceof Date) return v;
  const t = String(v).replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  const d = new Date(/[zZ]|[+-]\d{2}:\d{2}$/.test(t) ? t : `${t}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Gather everything the score needs in a handful of set-based queries, then score in memory. */
export async function loadCandidates(db: Db, now: Date): Promise<ContactSignals[]> {
  const triggerFrom = iso(new Date(now.getTime() - 45 * DAY));

  const [people, perContact, perAccount, driverRows, triggerRows, keyDateRows, requestRows, holds] = await Promise.all([
    db
      .select({
        // review: only the columns the score reads (was every contact column, 12,000 rows at 3,000 accounts).
        c: {
          id: S.contacts.id,
          accountId: S.contacts.accountId,
          fullName: S.contacts.fullName,
          title: S.contacts.title,
          function: S.contacts.function,
          seniority: S.contacts.seniority,
          status: S.contacts.status,
          doNotContact: S.contacts.doNotContact,
          email: S.contacts.email,
          phone: S.contacts.phone,
          linkedinUrl: S.contacts.linkedinUrl,
          lastTouchAt: S.contacts.lastTouchAt,
        },
        accountName: S.accounts.name,
        starred: S.accounts.starred,
        accountStatus: S.accounts.status,
        accountLastTouch: S.accounts.lastTouchAt,
        ownerIsMe: S.teammates.isMe,
      })
      .from(S.contacts)
      .innerJoin(S.accounts, eq(S.accounts.id, S.contacts.accountId))
      .leftJoin(S.teammates, eq(S.teammates.id, S.accounts.ownerId))
      .where(inArray(S.accounts.status, ["prospect", "engaged"])),
    db
      .select({
        contactId: S.interactionContacts.contactId,
        lastOut: sql<string | null>`max(${S.interactions.occurredAt}) filter (where ${S.interactions.direction} = 'outbound' and ${S.interactions.channel} <> 'note')`,
        lastIn: sql<string | null>`max(${S.interactions.occurredAt}) filter (where ${S.interactions.direction} = 'inbound')`,
        outs: sql<number>`(count(*) filter (where ${S.interactions.direction} = 'outbound' and ${S.interactions.channel} <> 'note'))::int`,
        replies: sql<number>`(count(*) filter (where ${S.interactions.direction} = 'inbound'))::int`,
        positive: sql<number>`(count(*) filter (where ${S.interactions.direction} = 'inbound' and ${S.interactions.category} = 'reply_positive'))::int`,
        meetings: sql<number>`(count(*) filter (where ${S.interactions.channel} = 'meeting'))::int`,
        lastCategory: sql<string | null>`(array_agg(${S.interactions.category} order by ${S.interactions.occurredAt} desc) filter (where ${S.interactions.direction} = 'inbound'))[1]`,
      })
      .from(S.interactionContacts)
      .innerJoin(S.interactions, eq(S.interactions.id, S.interactionContacts.interactionId))
      .groupBy(S.interactionContacts.contactId),
    db
      .select({ accountId: S.interactions.accountId, lastOut: sql<string | null>`max(${S.interactions.occurredAt})` })
      .from(S.interactions)
      .where(and(eq(S.interactions.direction, "outbound"), sql`${S.interactions.channel} <> 'note'`, isNotNull(S.interactions.accountId)))
      .groupBy(S.interactions.accountId),
    driverMatches(db, now, 400),
    // Account triggers (news, job change, funding): the account's own, or country-wide ones where it operates.
    db
      .select({ accountId: sql<string>`coalesce(${S.triggers.accountId}, ${S.accountLocations.accountId})`, t: S.triggers })
      .from(S.triggers)
      .leftJoin(S.accountLocations, and(isNull(S.triggers.accountId), eq(S.triggers.country, S.accountLocations.country)))
      .where(
        and(
          inArray(S.triggers.type, ["news", "job_change", "funding"]),
          or(isNotNull(S.triggers.accountId), isNotNull(S.accountLocations.id)),
          isNotNull(S.triggers.date),
          gte(S.triggers.date, triggerFrom),
          lte(S.triggers.date, iso(new Date(now.getTime() + 14 * DAY))),
        ),
      ),
    db
      .select({ accountId: S.keyDates.accountId, date: S.keyDates.date, reason: S.keyDates.reason, contactId: S.keyDates.contactId })
      .from(S.keyDates)
      .where(eq(S.keyDates.status, "open"))
      .orderBy(S.keyDates.date),
    db
      .select({ accountId: S.tasks.accountId, n: sql<number>`count(*)::int` })
      .from(S.tasks)
      .where(and(eq(S.tasks.type, "request"), eq(S.tasks.status, "open"), isNotNull(S.tasks.accountId)))
      .groupBy(S.tasks.accountId),
    loadFeedback(db),
  ]);
  // stream: inbound. Threads waiting on a reply past their gap (No reply on Today).
  const noReply = await noReplyByContact(db, now);

  const byContact = new Map(perContact.map((r) => [r.contactId, r]));
  const acctOut = new Map(perAccount.map((r) => [r.accountId!, ts(r.lastOut)]));
  const drivers = group(driverRows, (r) => r.accountId);
  const triggers = group(triggerRows, (r) => r.accountId);
  const keyDates = group(keyDateRows, (r) => r.accountId);
  const requests = new Map(requestRows.map((r) => [r.accountId!, r.n]));
  const holdFor = new Map<string, Date>();
  for (const h of holds.entries) if (h.until && new Date(h.until) > now) holdFor.set(h.contactId, new Date(h.until));

  return people.map(({ c, accountName, starred, accountStatus, accountLastTouch, ownerIsMe }) => {
    const x = byContact.get(c.id);
    const accId = c.accountId!;
    const kds = keyDates.get(accId) ?? [];
    // Nearest open key date (this person's, or the account's) drives "due"; a far-off one after "not now" holds them.
    const kd = kds.find((k) => !k.contactId || k.contactId === c.id) ?? null;
    const lastCat = x?.lastCategory ?? null;
    let holdUntil = holdFor.get(c.id) ?? null;
    if (lastCat === "not_now" && kd && new Date(kd.date).getTime() > now.getTime() + 14 * DAY) {
      const d = new Date(kd.date);
      if (!holdUntil || d > holdUntil) holdUntil = new Date(d.getTime() - 14 * DAY);
    }
    const out = ts(x?.lastOut);
    return {
      contactId: c.id,
      accountId: accId,
      accountName,
      contactName: c.fullName,
      title: c.title,
      function: c.function,
      seniority: c.seniority,
      status: c.status,
      doNotContact: c.doNotContact,
      hasEmail: !!c.email,
      hasPhone: !!c.phone,
      hasLinkedin: !!c.linkedinUrl,
      lastTouchAt: c.lastTouchAt ?? accountLastTouch ?? null,
      lastOutboundAt: out,
      lastInboundAt: ts(x?.lastIn),
      accountLastOutboundAt: acctOut.get(accId) ?? null,
      outboundCount: x?.outs ?? 0,
      replyCount: x?.replies ?? 0,
      positiveReplyCount: x?.positive ?? 0,
      meetingCount: x?.meetings ?? 0,
      lastInboundCategory: lastCat,
      holdUntil,
      accountStarred: starred,
      ownedByMe: !!ownerIsMe,
      accountStatus,
      drivers: (drivers.get(accId) ?? []).map((d) => ({ name: d.name, date: d.date, entityCount: d.entityCount, countries: d.countries, category: d.category })),
      triggers: (triggers.get(accId) ?? []).map((r) => ({ type: r.t.type as "news", title: r.t.title, date: r.t.date })),
      keyDate: kd ? { date: kd.date, reason: kd.reason } : null,
      openTeamRequests: requests.get(accId) ?? 0,
      noReply: noReply.get(c.id) ?? null,
    };
  });
}

function group<T>(rows: T[], key: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const a = m.get(k);
    if (a) a.push(r);
    else m.set(k, [r]);
  }
  return m;
}

export type { Feedback };

/** The ranked list the Today screen and /api/suggestions share. */
export async function getSuggestions(db: Db, now = new Date(), limit = 5): Promise<Suggestion[]> {
  const [settings, fb] = await Promise.all([loadScoreSettings(db), loadFeedback(db)]);
  const cfg: ScoreConfig = {
    ...DEFAULT_CONFIG,
    minGapBusinessDays: settings.minGapBusinessDays,
    feedback: fb.entries.filter((e) => e.kind === "not_relevant").map((e) => ({ contactId: e.contactId, accountId: e.accountId, features: e.features, at: e.at })),
  };
  const candidates = await loadCandidates(db, now);
  return rankSuggestions(candidates, now, cfg, limit).items;
}

/** Store a "not relevant" / "snooze" answer; the features come from the same signals the score used. */
export async function recordSuggestionFeedback(db: Db, contactId: string, kind: "not_relevant" | "snooze", now = new Date()) {
  const [c] = await db.select({ id: S.contacts.id, accountId: S.contacts.accountId }).from(S.contacts).where(eq(S.contacts.id, contactId));
  if (!c) return null;
  let features: string[] = [];
  if (kind === "not_relevant") {
    const mine = (await loadCandidates(db, now)).find((x) => x.contactId === contactId);
    features = mine ? featuresOf(mine) : [];
  }
  return recordFeedback(db, { contactId, accountId: c.accountId, kind, features }, now);
}
