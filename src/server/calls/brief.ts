import { and, asc, desc, eq, gte, inArray, notInArray } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { MANDATES } from "../mandates/data";
import { nextPhase } from "../mandates/next";
import { getAccountStageHistory, type AccountStageChange } from "../queries/stageHistory";
import type { Channel, Language, Stage } from "@/lib/types";

export type PreCallBrief = {
  account: { id: string; name: string; industry: string | null; hqCountry: string | null; countries: string[] };
  who: {
    contactId: string;
    name: string;
    firstName: string;
    title: string | null;
    language: Language | null;
    phone: string | null;
    email: string | null;
    othersCount: number;
  } | null;
  whyNow: {
    mandate: { country: string; countryName: string; label: string; date: string; daysAway: number; confirmed: boolean } | null;
    triggers: { title: string; date: string | null; country: string | null }[];
    keyDates: { date: string; reason: string }[];
  };
  touches: { id: string; channel: Channel; direction: string; at: Date; headline: string; summary: string | null }[];
  /** Up to three open questions or objections lifted from memory and classified replies. */
  open: string[];
  /** One line, in the contact's language (en, or fi when the contact writes Finnish). */
  opener: string;
  opportunity: { id: string; stage: Stage; meetingAt: Date | null; nextStep: string | null } | null;
  history: AccountStageChange[];
};

const DAY = 86_400_000;
const OPEN_RE = /\[objection\]|\[not_now\]|\?|\b(concern|worried|budget|objection|question|unsure|waiting for|blocked|compliance|erp|vendor|already have|kysymys|huoli|budjetti|epäilee)\b/i;

const monthYear = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
const dayMonth = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" });

const rankSeniority: Record<string, number> = { c_level: 0, vp: 1, director: 2, head: 3, manager: 4, specialist: 5, other: 6 };

function stripMemoryDate(entry: string): string {
  return entry.replace(/^\d{4}-\d{2}-\d{2}\s+/, "").trim();
}

/** Builds the one-line opener. Exported for tests. */
export function suggestOpener(p: {
  firstName: string | null;
  accountName: string;
  language: Language | null;
  agreedNextStep: string | null;
  keyDate: { date: string; reason: string } | null;
  mandate: PreCallBrief["whyNow"]["mandate"];
  countries: string[];
}): string {
  const fi = p.language === "fi";
  const hi = p.firstName ? `${p.firstName}, ` : "";
  if (p.agreedNextStep) {
    return fi ? `${hi}viimeksi sovimme: ${p.agreedNextStep.replace(/[.\s]+$/, "")}. Miten se on edennyt?` : `${hi}last time we agreed: ${p.agreedNextStep.replace(/[.\s]+$/, "")}. How has that moved?`;
  }
  if (p.keyDate) {
    const when = dayMonth.format(new Date(`${p.keyDate.date}T00:00:00Z`));
    return fi ? `${hi}pyysit minua palaamaan asiaan noin ${when}. Onko nyt hyvä hetki?` : `${hi}you asked me to come back around ${when}. Is now a good moment?`;
  }
  if (p.mandate && p.mandate.daysAway <= 500) {
    const when = monthYear.format(new Date(`${p.mandate.date}T00:00:00Z`));
    return fi
      ? `${hi}${p.mandate.countryName}: ${p.mandate.label} (${when}). Miten ${p.accountName} on valmistautunut?`
      : `${hi}${p.mandate.countryName}'s e-invoicing step "${p.mandate.label}" lands in ${when}. How is ${p.accountName} preparing?`;
  }
  const where = p.countries.length > 1 ? `across ${p.countries.slice(0, 3).join(", ")}` : "in your markets";
  return fi ? `${hi}miten ${p.accountName} hoitaa verkkolaskutuksen tällä hetkellä?` : `${hi}how is ${p.accountName} handling e-invoicing ${where} today?`;
}

/**
 * Everything for a 30-second pre-call read: who, why now, last three touches, open questions,
 * a suggested opener and the meeting or deal context. Pure reads.
 */
export async function getPreCallBrief(db: Db, accountId: string, opts: { contactId?: string | null; now?: Date } = {}): Promise<PreCallBrief | null> {
  const now = opts.now ?? new Date();
  const [acc] = await db.select().from(S.accounts).where(eq(S.accounts.id, accountId));
  if (!acc) return null;

  const [locations, contacts, opps, touches, memory, objections, keyDates, voiceTasks, history] = await Promise.all([
    db.select({ country: S.accountLocations.country }).from(S.accountLocations).where(eq(S.accountLocations.accountId, accountId)),
    db.select().from(S.contacts).where(eq(S.contacts.accountId, accountId)),
    db.select().from(S.opportunities).where(and(eq(S.opportunities.accountId, accountId), notInArray(S.opportunities.stage, ["won", "lost"]))).orderBy(desc(S.opportunities.updatedAt)),
    db.select().from(S.interactions).where(eq(S.interactions.accountId, accountId)).orderBy(desc(S.interactions.occurredAt)).limit(3),
    db.select().from(S.accountMemory).where(eq(S.accountMemory.accountId, accountId)).orderBy(desc(S.accountMemory.createdAt)).limit(30),
    db
      .select({ type: S.interactions.objectionType, summary: S.interactions.summary })
      .from(S.interactions)
      .where(and(eq(S.interactions.accountId, accountId), inArray(S.interactions.direction, ["inbound"])))
      .orderBy(desc(S.interactions.occurredAt))
      .limit(10),
    db
      .select()
      .from(S.keyDates)
      .where(and(eq(S.keyDates.accountId, accountId), eq(S.keyDates.status, "open")))
      .orderBy(asc(S.keyDates.date)),
    db
      .select({ title: S.tasks.title })
      .from(S.tasks)
      .where(and(eq(S.tasks.accountId, accountId), eq(S.tasks.status, "open"), eq(S.tasks.source, "voice")))
      .orderBy(desc(S.tasks.createdAt))
      .limit(1),
    getAccountStageHistory(db, accountId, 12),
  ]);

  const opp = opps.find((o) => o.meetingAt && o.meetingAt.getTime() >= now.getTime() - DAY) ?? opps[0] ?? null;

  // Who: the explicit contact, else the deal's contact, else the most senior active person we may write to.
  const eligible = contacts.filter((c) => c.status === "active");
  const ranked = [...eligible].sort((a, b) => Number(a.doNotContact) - Number(b.doNotContact) || (rankSeniority[a.seniority ?? "other"] ?? 6) - (rankSeniority[b.seniority ?? "other"] ?? 6));
  const chosen = contacts.find((c) => c.id === opts.contactId) ?? contacts.find((c) => c.id === opp?.contactId) ?? ranked[0] ?? null;

  const countries = [...new Set([acc.hqCountry, ...locations.map((l) => l.country)].filter((c): c is string => !!c).map((c) => c.toUpperCase()))];
  let mandate: PreCallBrief["whyNow"]["mandate"] = null;
  for (const m of MANDATES) {
    if (!countries.includes(m.code)) continue;
    const p = nextPhase(m, now);
    if (!p) continue;
    const daysAway = Math.round((Date.parse(`${p.date}T00:00:00Z`) - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / DAY);
    if (!mandate || p.date < mandate.date) mandate = { country: m.code, countryName: m.name, label: p.label, date: p.date, daysAway, confirmed: p.confirmed };
  }

  const today = now.toISOString().slice(0, 10);
  const trig = countries.length
    ? await db.select().from(S.triggers).where(and(inArray(S.triggers.country, countries), gte(S.triggers.date, today))).orderBy(asc(S.triggers.date)).limit(3)
    : [];

  const open: string[] = [];
  for (const o of objections) if (o.type && !open.length) open.push(`Objection: ${o.type}${o.summary ? ` (${o.summary})` : ""}`);
  for (const m of memory) {
    if (open.length >= 3) break;
    if (OPEN_RE.test(m.entry)) open.push(stripMemoryDate(m.entry));
  }

  const nearKey = keyDates.find((k) => k.date <= new Date(now.getTime() + 21 * DAY).toISOString().slice(0, 10)) ?? null;
  const whyMandate = mandate;
  const opener = suggestOpener({
    firstName: chosen?.firstName ?? chosen?.fullName.split(" ")[0] ?? null,
    accountName: acc.name,
    language: chosen?.language ?? null,
    agreedNextStep: opp?.nextStep ?? voiceTasks[0]?.title ?? null,
    keyDate: nearKey ? { date: nearKey.date, reason: nearKey.reason } : null,
    mandate: whyMandate,
    countries,
  });

  return {
    account: { id: acc.id, name: acc.name, industry: acc.industry, hqCountry: acc.hqCountry, countries },
    who: chosen
      ? {
          contactId: chosen.id,
          name: chosen.fullName,
          firstName: chosen.firstName ?? chosen.fullName.split(" ")[0],
          title: chosen.title,
          language: chosen.language,
          phone: chosen.phone,
          email: chosen.email,
          othersCount: Math.max(contacts.length - 1, 0),
        }
      : null,
    whyNow: {
      mandate,
      triggers: trig.map((t) => ({ title: t.title, date: t.date, country: t.country })),
      keyDates: keyDates.slice(0, 3).map((k) => ({ date: k.date, reason: k.reason })),
    },
    touches: touches.map((t) => ({
      id: t.id,
      channel: t.channel,
      direction: t.direction,
      at: t.occurredAt,
      headline: t.subject ?? (t.direction === "inbound" ? "Reply received" : "Sent"),
      summary: t.summary ?? (t.body ? t.body.slice(0, 160) : null),
    })),
    open,
    opener,
    opportunity: opp ? { id: opp.id, stage: opp.stage, meetingAt: opp.meetingAt, nextStep: opp.nextStep } : null,
    history,
  };
}
