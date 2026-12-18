/**
 * Read side of the Drafts studio: the grouped list and the compose context
 * (who, what we know with sources, what happened, why now, which colleagues).
 */
import { getAccountDrivers } from "../drivers/account";
import { getObjectionAnswers } from "../library/objections";
import { and, asc, desc, eq, gt, gte, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { countryName } from "./constants";
import { getSenderSettings, type SenderSettings } from "./sender";

const DAY = 86_400_000;

export type DraftListRow = {
  id: string;
  status: "draft" | "sent" | "discarded";
  channel: string;
  language: string;
  angle: string | null;
  subject: string | null;
  preview: string;
  quality: S.DraftQuality | null;
  readyAt: string | null;
  updatedAt: string;
  sentAt: string | null;
  contactId: string | null;
  contactName: string | null;
  contactTitle: string | null;
  accountId: string | null;
  accountName: string | null;
  versions: number;
};

export type DraftGroups = { needsReview: DraftListRow[]; ready: DraftListRow[]; sent: DraftListRow[] };

const preview = (text: string) =>
  text
    .replace(/\[STUB[^\]]*\]/g, "")
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l && !/^(hi|hello|dear|hei|moi)\b.{0,40}[,!]?$/i.test(l))
    .join(" ")
    .slice(0, 160);

export async function listDrafts(db: Db, now = new Date()): Promise<DraftGroups> {
  const weekAgo = new Date(now.getTime() - 7 * DAY);
  const rows = await db
    .select({
      d: S.drafts,
      contactName: S.contacts.fullName,
      contactTitle: S.contacts.title,
      accountName: S.accounts.name,
      sentAt: S.interactions.occurredAt,
      versions: sql<number>`(select count(*)::int from ${S.draftVersions} v where v.draft_id = ${S.drafts.id})`,
    })
    .from(S.drafts)
    .leftJoin(S.contacts, eq(S.contacts.id, S.drafts.contactId))
    .leftJoin(S.accounts, eq(S.accounts.id, S.drafts.accountId))
    .leftJoin(S.interactions, eq(S.interactions.id, S.drafts.sentInteractionId))
    .where(or(eq(S.drafts.status, "draft"), and(eq(S.drafts.status, "sent"), gte(S.drafts.updatedAt, weekAgo))))
    .orderBy(desc(S.drafts.updatedAt))
    .limit(200);

  const groups: DraftGroups = { needsReview: [], ready: [], sent: [] };
  for (const r of rows) {
    const d = r.d;
    const row: DraftListRow = {
      id: d.id,
      status: d.status,
      channel: d.channel,
      language: d.language,
      angle: d.angle,
      subject: d.subject,
      preview: preview(d.finalText ?? d.text),
      quality: d.quality ?? null,
      readyAt: d.readyAt?.toISOString() ?? null,
      updatedAt: d.updatedAt.toISOString(),
      sentAt: r.sentAt?.toISOString() ?? null,
      contactId: d.contactId,
      contactName: r.contactName,
      contactTitle: r.contactTitle,
      accountId: d.accountId,
      accountName: r.accountName,
      versions: r.versions,
    };
    if (d.status === "sent") groups.sent.push(row);
    else if (d.readyAt) groups.ready.push(row); // Hugo's judgement wins over the gate
    else groups.needsReview.push(row);
  }
  return groups;
}

export type ComposeContext = {
  contact: { id: string; fullName: string; firstName: string | null; title: string | null; email: string | null; phone: string | null; linkedinUrl: string | null; language: string | null; seniority: string | null; function: string | null };
  account: { id: string; name: string; industry: string | null; hqCountry: string | null; sizeBand: string | null; status: string; ownerId: string | null };
  facts: { id: string; claim: string; source: string; sourceUrl: string | null; foundAt: string | null; expiresAt: string | null }[];
  interactions: { id: string; at: string; channel: string; direction: string; subject: string | null; summary: string | null }[];
  /** Business drivers and account triggers, most pressing first ("Why now"). */
  drivers: { id: string; kind: "driver" | "trigger"; name: string; label: string; date: string | null; daysTo: number | null; phase: string | null; whyNow: string; confirmed: boolean; sourceUrl: string | null; countries: string[]; entityName: string | null }[];
  keyDates: { id: string; date: string; reason: string }[];
  memory: string[];
  /** Colleagues for the meeting-slot picker: the owner first, then teammates with calendar access. */
  colleagues: { id: string; name: string; email: string; role: string | null; isOwner: boolean }[];
  me: { name: string; email: string } | null;
  /** Profile (Settings) first, voice profile as fallback: time zone and the default follow-up offset. */
  sender: Pick<SenderSettings, "name" | "timeZone" | "followUpDays" | "language">;
  blocked: string | null;
  /** library stream: set when the latest inbound was an objection; answers come from the product library. */
  objection?: { type: string; answers: { productName: string; objection: string; answer: string }[] } | null;
};

async function loadObjection(db: Db, accountId: string): Promise<ComposeContext["objection"]> {
  const [last] = await db
    .select({ direction: S.interactions.direction, category: S.interactions.category, objectionType: S.interactions.objectionType })
    .from(S.interactions)
    .where(and(eq(S.interactions.accountId, accountId), eq(S.interactions.direction, "inbound")))
    .orderBy(desc(S.interactions.occurredAt))
    .limit(1);
  if (!last || (last.category !== "objection" && !last.objectionType)) return null;
  const type = last.objectionType ?? "other";
  const answers = await getObjectionAnswers(db, type, accountId, 3);
  return { type, answers: answers.map((h) => ({ productName: h.productName, objection: h.objection, answer: h.answer })) };
}

export async function loadComposeContext(db: Db, contactId: string, now = new Date()): Promise<ComposeContext | null> {
  const [c] = await db.select().from(S.contacts).where(eq(S.contacts.id, contactId));
  if (!c || !c.accountId) return null;
  const accountId = c.accountId;
  const today = now.toISOString().slice(0, 10);
  const [[a], facts, inter, drivers, kds, memory, team, sender] = await Promise.all([
    db.select().from(S.accounts).where(eq(S.accounts.id, accountId)),
    db
      .select()
      .from(S.accountFacts)
      .where(and(eq(S.accountFacts.accountId, accountId), or(isNull(S.accountFacts.expiresAt), gt(S.accountFacts.expiresAt, now))))
      .orderBy(desc(S.accountFacts.foundAt))
      .limit(8),
    db
      .select({ id: S.interactions.id, at: S.interactions.occurredAt, channel: S.interactions.channel, direction: S.interactions.direction, subject: S.interactions.subject, summary: S.interactions.summary })
      .from(S.interactions)
      .where(eq(S.interactions.accountId, accountId))
      .orderBy(desc(S.interactions.occurredAt))
      .limit(5),
    getAccountDrivers(db, accountId, { now }),
    db
      .select({ id: S.keyDates.id, date: S.keyDates.date, reason: S.keyDates.reason })
      .from(S.keyDates)
      .where(and(eq(S.keyDates.accountId, accountId), eq(S.keyDates.status, "open")))
      .orderBy(asc(S.keyDates.date))
      .limit(3),
    db.select({ entry: S.accountMemory.entry }).from(S.accountMemory).where(eq(S.accountMemory.accountId, accountId)).orderBy(desc(S.accountMemory.createdAt)).limit(3),
    db.select().from(S.teammates).where(or(eq(S.teammates.calendarAccess, true), eq(S.teammates.isMe, true))).orderBy(asc(S.teammates.name)),
    getSenderSettings(db),
  ]);
  if (!a) return null;
  const objection = await loadObjection(db, accountId);
  const me = team.find((t) => t.isMe) ?? null;
  const seen = new Set<string>();
  const colleagues = team
    .filter((t) => !t.isMe && t.calendarAccess)
    .map((t) => ({ id: t.id, name: t.name, email: t.email, role: t.role, isOwner: t.id === a.ownerId }))
    .sort((x, y) => Number(y.isOwner) - Number(x.isOwner));
  return {
    contact: { id: c.id, fullName: c.fullName, firstName: c.firstName, title: c.title, email: c.email, phone: c.phone, linkedinUrl: c.linkedinUrl, language: c.language, seniority: c.seniority, function: c.function },
    account: { id: a.id, name: a.name, industry: a.industry, hqCountry: a.hqCountry, sizeBand: a.sizeBand, status: a.status, ownerId: a.ownerId },
    facts: facts.map((f) => ({ id: f.id, claim: f.claim, source: f.source, sourceUrl: f.sourceUrl, foundAt: f.foundAt?.toISOString() ?? null, expiresAt: f.expiresAt?.toISOString() ?? null })),
    interactions: inter.map((i) => ({ ...i, at: i.at.toISOString() })),
    drivers: drivers
      .filter((d) => !seen.has(d.name) && !!seen.add(d.name))
      .slice(0, 6)
      .map((d) => ({ id: d.id, kind: d.kind, name: d.name, label: d.label, date: d.date, daysTo: d.daysTo, phase: d.phase, whyNow: d.whyNow, confirmed: d.confidence === "confirmed", sourceUrl: d.sourceUrl, countries: d.countries, entityName: d.entityNames[0] ?? null })),
    keyDates: kds,
    memory: memory.map((m) => m.entry),
    colleagues,
    me: me ? { name: sender.name || me.name, email: me.email } : null,
    sender: { name: sender.name, timeZone: sender.timeZone, followUpDays: sender.followUpDays, language: sender.language },
    objection,
    blocked: c.doNotContact ? "This person asked not to be contacted." : c.status !== "active" ? (c.status === "left" ? "This person has left the company." : "This address bounced.") : null,
  };
}

export async function getDraft(db: Db, id: string) {
  const [d] = await db.select().from(S.drafts).where(and(eq(S.drafts.id, id), ne(S.drafts.status, "discarded")));
  if (!d) return null;
  const versions = await db.select().from(S.draftVersions).where(eq(S.draftVersions.draftId, id)).orderBy(asc(S.draftVersions.n));
  const [sent] = d.sentInteractionId ? await db.select({ at: S.interactions.occurredAt }).from(S.interactions).where(eq(S.interactions.id, d.sentInteractionId)) : [];
  return { draft: d, versions, sentAt: sent?.at ?? null };
}

/** An open draft already in progress for this contact (so "Draft" from a contact row resumes instead of duplicating). */
export async function openDraftFor(db: Db, contactId: string) {
  const [d] = await db
    .select({ id: S.drafts.id })
    .from(S.drafts)
    .where(and(eq(S.drafts.contactId, contactId), eq(S.drafts.status, "draft")))
    .orderBy(desc(S.drafts.updatedAt))
    .limit(1);
  return d?.id ?? null;
}
