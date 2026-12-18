/** Read-only account dossier for an email address, used by the Outlook pane. */
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { getAccountDrivers } from "../drivers/account";

export const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "icloud.com", "me.com",
  "proton.me", "protonmail.com", "aol.com", "gmx.com", "gmx.net", "mail.com",
]);

export const normaliseEmail = (s: string) => s.trim().toLowerCase();
export const emailDomain = (e: string) => e.slice(e.lastIndexOf("@") + 1);
export const looksLikeEmail = (s: string) => /^[^\s@<>()]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/i.test(s) && s.length <= 254;

export type Dossier = {
  match: "contact" | "domain";
  email: string;
  contact: { id: string; name: string; title: string | null; doNotContact: boolean } | null;
  account: { id: string; name: string; status: string; owner: string | null; stage: string | null; nextStep: string | null };
  driver: { name: string; label: string; whyNow: string; date: string | null } | null;
  touches: { channel: string; direction: string; at: string; subject: string | null }[];
  tasks: { title: string; dueAt: string | null }[];
  keyDates: { date: string; reason: string }[];
  links: { open: string; draft: string | null };
};
export type LookupResult = { email: string; known: false; addUrl: string } | ({ known: true } & Dossier);

const STAGE_RANK = ["booked", "held", "opportunity", "proposal"] as const;

export async function findMatch(db: Db, email: string): Promise<{ by: "contact" | "domain"; accountId: string; contactId: string | null } | null> {
  const [c] = await db
    .select({ id: S.contacts.id, accountId: S.contacts.accountId })
    .from(S.contacts)
    .where(sql`lower(${S.contacts.email}) = ${email}`)
    .limit(1);
  if (c?.accountId) return { by: "contact", accountId: c.accountId, contactId: c.id };
  const domain = emailDomain(email);
  if (FREE_MAIL.has(domain)) return null;
  // Primary domain first; deterministic when two accounts share a domain.
  const rows = await db
    .select({ id: S.accounts.id })
    .from(S.accounts)
    .where(sql`${domain} = ANY(${S.accounts.domains})`)
    .orderBy(asc(S.accounts.createdAt))
    .limit(1);
  return rows[0] ? { by: "domain", accountId: rows[0].id, contactId: null } : null;
}

export async function lookupEmail(db: Db, rawEmail: string, now = new Date()): Promise<LookupResult> {
  const email = normaliseEmail(rawEmail);
  const m = await findMatch(db, email);
  const addUrl = `/import?email=${encodeURIComponent(email)}`;
  if (!m) return { email, known: false, addUrl };

  const [acc] = await db
    .select({ a: S.accounts, owner: S.teammates.name })
    .from(S.accounts)
    .leftJoin(S.teammates, eq(S.teammates.id, S.accounts.ownerId))
    .where(eq(S.accounts.id, m.accountId));
  if (!acc) return { email, known: false, addUrl };

  const [contact, opps, touches, tasks, keyDates, drivers] = await Promise.all([
    m.contactId
      ? db.select().from(S.contacts).where(eq(S.contacts.id, m.contactId)).then((r) => r[0] ?? null)
      : Promise.resolve(null),
    db.select({ stage: S.opportunities.stage, nextStep: S.opportunities.nextStep, updatedAt: S.opportunities.updatedAt }).from(S.opportunities).where(eq(S.opportunities.accountId, m.accountId)).orderBy(desc(S.opportunities.updatedAt)),
    db.select({ channel: S.interactions.channel, direction: S.interactions.direction, at: S.interactions.occurredAt, subject: S.interactions.subject }).from(S.interactions).where(and(eq(S.interactions.accountId, m.accountId), eq(S.interactions.needsReview, false))).orderBy(desc(S.interactions.occurredAt)).limit(3),
    db.select({ title: S.tasks.title, dueAt: S.tasks.dueAt }).from(S.tasks).where(and(eq(S.tasks.accountId, m.accountId), eq(S.tasks.status, "open"))).orderBy(sql`${S.tasks.dueAt} asc nulls last`).limit(3),
    db.select({ date: S.keyDates.date, reason: S.keyDates.reason }).from(S.keyDates).where(and(eq(S.keyDates.accountId, m.accountId), eq(S.keyDates.status, "open"))).orderBy(asc(S.keyDates.date)).limit(3),
    getAccountDrivers(db, m.accountId, { now }),
  ]);

  const open = opps.filter((o) => (STAGE_RANK as readonly string[]).includes(o.stage));
  const best = [...open].sort((a, b) => STAGE_RANK.indexOf(b.stage as (typeof STAGE_RANK)[number]) - STAGE_RANK.indexOf(a.stage as (typeof STAGE_RANK)[number]))[0] ?? opps[0] ?? null;
  const top = drivers[0] ?? null;

  return {
    known: true,
    match: m.by,
    email,
    contact: contact ? { id: contact.id, name: contact.fullName, title: contact.title, doNotContact: contact.doNotContact } : null,
    account: { id: acc.a.id, name: acc.a.name, status: acc.a.status, owner: acc.owner ?? null, stage: best?.stage ?? null, nextStep: best?.nextStep ?? null },
    driver: top ? { name: top.name, label: top.label, whyNow: top.whyNow, date: top.date } : null,
    touches: touches.map((t) => ({ channel: t.channel, direction: t.direction, at: t.at.toISOString(), subject: t.subject })),
    tasks: tasks.map((t) => ({ title: t.title, dueAt: t.dueAt?.toISOString() ?? null })),
    keyDates,
    links: {
      open: `/accounts/${acc.a.id}`,
      draft: contact && !contact.doNotContact ? `/drafts/new?contactId=${contact.id}&angle=follow_up` : null,
    },
  };
}

/** Light matches for the other people on the message, so the pane can offer them when the sender is unknown. */
export async function lookupMany(db: Db, emails: string[]) {
  const out: { email: string; accountName: string; contactName: string | null }[] = [];
  for (const e of emails) {
    const m = await findMatch(db, e);
    if (!m) continue;
    const [r] = await db
      .select({ account: S.accounts.name, contact: S.contacts.fullName })
      .from(S.accounts)
      .leftJoin(S.contacts, eq(S.contacts.id, m.contactId ?? sql`null`))
      .where(eq(S.accounts.id, m.accountId));
    if (r) out.push({ email: e, accountName: r.account, contactName: r.contact ?? null });
  }
  return out;
}

