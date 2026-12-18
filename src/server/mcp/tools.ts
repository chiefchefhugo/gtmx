/**
 * Connector tools as plain functions over the database (the MCP wiring is in server.ts).
 * Every write here creates a draft or a logged touch; nothing ever sends a message.
 */
import { and, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import { assembleDraftInput } from "../drafting/assemble";
import { LINKEDIN_LIMIT, countWords, type DraftChannel, type DraftLanguage } from "../drafting/constants";
import { evaluateDraft, groundedFacts, passes } from "../drafting/gate";
import { getSuggestions } from "../scoring/signals";
import { allBannedPhrases } from "../integrations/ai/writing-rules";
import { buildWritingBrief } from "./brief";

export type ToolCtx = { db: Db; origin: string; now?: Date };

const uuid = z.uuid({ message: "Use an id returned by find_people or next_moves" });
export const channelSchema = z.enum(["email", "linkedin", "call"]);
export const languageSchema = z.enum(["en", "fi"]);

// ---------------------------------------------------------------- find_people

export const FindPeopleInput = z.object({
  query: z.string().trim().min(2).max(120).describe('A name, company or both, e.g. "Juha Vesi", "Juha at Vesi", "CFO Kuljetus"'),
  limit: z.number().int().min(1).max(20).default(8).describe("Maximum people to return"),
});

const STOP = new Set(["at", "from", "in", "the", "of", "and", "to", "for", "oy", "oyj", "ab", "ltd"]);
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function findPeople(ctx: ToolCtx, input: z.input<typeof FindPeopleInput>) {
  const { query, limit } = FindPeopleInput.parse(input);
  const words = query
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((w) => w.length >= 2 && !STOP.has(w))
    .slice(0, 5);
  if (!words.length) return { people: [], accounts: [] };
  // Every word must match the person's name, title, email or their company's name.
  const personWord = (w: string): SQL => {
    const like = `%${escapeLike(w)}%`;
    return or(ilike(S.contacts.fullName, like), ilike(S.contacts.title, like), ilike(S.contacts.email, like), ilike(S.accounts.name, like))!;
  };
  const people = await ctx.db
    .select({
      contactId: S.contacts.id,
      name: S.contacts.fullName,
      title: S.contacts.title,
      language: S.contacts.language,
      status: S.contacts.status,
      doNotContact: S.contacts.doNotContact,
      hasEmail: sql<boolean>`${S.contacts.email} is not null`,
      accountId: S.accounts.id,
      accountName: S.accounts.name,
    })
    .from(S.contacts)
    .innerJoin(S.accounts, eq(S.accounts.id, S.contacts.accountId))
    .where(and(...words.map(personWord)))
    .orderBy(S.contacts.fullName)
    .limit(limit);
  const accounts = await ctx.db
    .select({ accountId: S.accounts.id, name: S.accounts.name, industry: S.accounts.industry, country: S.accounts.hqCountry, status: S.accounts.status })
    .from(S.accounts)
    .where(or(...words.map((w) => ilike(S.accounts.name, `%${escapeLike(w)}%`))))
    .orderBy(S.accounts.nameKey)
    .limit(5);
  const peopleAccounts = new Set(people.map((p) => p.accountId));
  accounts.sort((a, b) => Number(peopleAccounts.has(b.accountId)) - Number(peopleAccounts.has(a.accountId)));
  return {
    people: people.map((p) => ({
      ...p,
      canContact: !p.doNotContact && p.status === "active",
    })),
    accounts,
  };
}

// ---------------------------------------------------------------- next_moves

export const NextMovesInput = z.object({ limit: z.number().int().min(1).max(10).default(5).describe("How many suggestions") });

export async function nextMoves(ctx: ToolCtx, input: z.input<typeof NextMovesInput>) {
  const { limit } = NextMovesInput.parse(input);
  const items = await getSuggestions(ctx.db, ctx.now ?? new Date(), limit);
  return {
    moves: items.map((s) => ({
      contactId: s.contactId,
      contactName: s.contactName,
      title: s.contactTitle,
      accountId: s.accountId,
      accountName: s.accountName,
      score: Math.round(s.score),
      why: s.reason,
      signal: s.signal,
      channel: s.channel,
      angle: s.angle,
      reasons: s.components.filter((c) => c.points > 0).map((c) => c.note),
    })),
  };
}

// ---------------------------------------------------------------- get_writing_brief

export const BriefInput = z.object({
  contactId: uuid.describe("The person to write to (from find_people or next_moves)"),
  channel: channelSchema.default("email").describe("email, linkedin (a connection note under 300 characters) or call (a talk track)"),
  language: languageSchema.optional().describe("en or fi. Default: the contact's language"),
  angle: z.string().trim().max(40).optional().describe("Optional angle: driver, peer_proof, ap_pain, erp or follow_up"),
  replyToInteractionId: uuid.optional().describe("Optional: the seller's unanswered email to follow up (an outbound interaction id from pastTouches)"),
});

export async function writingBrief(ctx: ToolCtx, input: z.input<typeof BriefInput>) {
  const b = BriefInput.parse(input);
  return buildWritingBrief(ctx.db, { contactId: b.contactId, channel: b.channel, language: b.language, angle: b.angle ?? null, replyToInteractionId: b.replyToInteractionId ?? null, now: ctx.now });
}

// ---------------------------------------------------------------- check_draft

export const CheckInput = z.object({
  contactId: uuid,
  channel: channelSchema,
  subject: z.string().max(300).optional().describe("Email subject (email only)"),
  body: z.string().min(1).max(8000).describe("The full message as the seller would send it, greeting and sign-off included"),
  replyToInteractionId: uuid.optional().describe("Set when this is a follow-up to an unanswered email (40-90 words)"),
});

export type CheckResult = {
  pass: boolean;
  reasons: string[];
  checks: {
    unique: boolean;
    similarity: number;
    grounded: boolean;
    groundedFactIds: string[];
    clean: boolean;
    cliches: string[];
    words: number;
    chars: number;
    lengthOk: boolean;
  };
};

/** GTMx's quality gate (unique opening vs the last 200 sent, grounded, clichés) plus the length and channel rules. */
export async function checkDraft(ctx: ToolCtx, input: z.input<typeof CheckInput>): Promise<CheckResult> {
  const c = CheckInput.parse(input);
  const a = await assembleDraftInput(ctx.db, { contactId: c.contactId, channel: c.channel, replyToInteractionId: c.replyToInteractionId ?? null, now: ctx.now });
  return gateFor(a, c.channel, c.body, c.subject, !!a.input.replyTo);
}

function gateFor(a: Awaited<ReturnType<typeof assembleDraftInput>>, channel: DraftChannel, body: string, subject: string | undefined, followUp: boolean): CheckResult {
  const q = evaluateDraft(body, { facts: a.input.facts, recentOpenings: a.recentOpenings, bannedPhrases: allBannedPhrases(a.bannedPhrases) });
  const reasons = [...q.reasons];
  const words = countWords(body);
  const chars = body.length;
  let lengthOk = true;
  if (channel === "email") {
    const [min, max] = followUp ? [40, 90] : [50, 120];
    if (words < min || words > max) {
      lengthOk = false;
      reasons.push(`Email body is ${words} words; keep it between ${min} and ${max}`);
    }
    const sw = countWords(subject ?? "");
    if (!subject?.trim()) reasons.push("An email needs a subject (2-6 words)");
    else if (!/^re:/i.test(subject.trim()) && (sw < 2 || sw > 6)) reasons.push(`Subject is ${sw} words; use 2-6 plain, specific words`);
    if ((body.match(/\?/g) ?? []).length > 1) reasons.push("More than one question in an email");
  }
  if (channel === "linkedin") {
    if (chars > LINKEDIN_LIMIT) {
      lengthOk = false;
      reasons.push(`LinkedIn note is ${chars} characters; the limit is ${LINKEDIN_LIMIT} including spaces`);
    }
    if (/https?:\/\//i.test(body)) reasons.push("No links in a LinkedIn note");
  }
  if (channel === "call" && !/^\s*[-•]/m.test(body)) reasons.push("A call talk track is bullet lines starting with \"- \"");
  if (body.includes("!")) reasons.push("Remove the exclamation mark");
  const lower = body.toLowerCase();
  for (const line of a.input.doNotRepeat) {
    const l = line.trim().toLowerCase();
    if (l.length >= 12 && lower.includes(l)) reasons.push(`Repeats a line already used with this account: "${line.trim()}"`);
  }
  if (q.closestOpening && !q.unique) reasons.push(`Closest earlier opening: "${q.closestOpening.slice(0, 160)}"`);
  return {
    pass: passes(q) && reasons.length === q.reasons.length,
    reasons,
    checks: { unique: q.unique, similarity: q.similarity, grounded: q.grounded, groundedFactIds: groundedFacts(body, a.input.facts), clean: q.clean, cliches: q.cliches, words, chars, lengthOk },
  };
}

// ---------------------------------------------------------------- save_draft

export const SaveInput = z.object({
  contactId: uuid,
  channel: channelSchema,
  language: languageSchema,
  subject: z.string().max(300).optional(),
  body: z.string().min(1).max(8000).describe("The final message text"),
  angle: z.string().trim().max(40).optional().describe("The angle id used (driver, peer_proof, ap_pain, erp, follow_up)"),
});

/** Saves the message as a GTMx draft (status draft, source connector). Never sends. Returns the link to review it. */
export async function saveDraft(ctx: ToolCtx, input: z.input<typeof SaveInput>) {
  const s = SaveInput.parse(input);
  const a = await assembleDraftInput(ctx.db, { contactId: s.contactId, channel: s.channel, language: s.language as DraftLanguage, now: ctx.now });
  const check = gateFor(a, s.channel, s.body, s.subject, false);
  const { closestOpening: _c, ...quality } = evaluateDraft(s.body, { facts: a.input.facts, recentOpenings: a.recentOpenings, bannedPhrases: allBannedPhrases(a.bannedPhrases) });
  void _c;
  const sources: S.DraftSource[] = check.checks.groundedFactIds.map((id) => {
    const f = a.facts.find((x) => x.id === id);
    return { kind: f?.kind === "trigger" ? ("trigger" as const) : ("account" as const), id, label: (f?.claim ?? id).slice(0, 120) };
  });
  const subject = s.channel === "email" ? (s.subject?.trim() || null) : null;
  const angle = s.angle?.trim() || null;
  const draft = await ctx.db.transaction(async (tx) => {
    const [d] = await tx
      .insert(S.drafts)
      .values({
        accountId: a.account.id,
        contactId: a.contact.id,
        channel: s.channel,
        language: s.language,
        angle,
        subject,
        text: s.body.trim(),
        sources,
        similarityScore: quality.similarity,
        quality: { ...quality, reasons: check.reasons, retried: false },
        model: "claude-connector",
        source: "connector",
      })
      .returning();
    await tx.insert(S.draftVersions).values({ draftId: d.id, n: 1, kind: "connector", channel: s.channel, language: s.language, angle, subject, text: d.text, sources, quality: d.quality, model: "claude-connector" });
    return d;
  });
  return {
    draftId: draft.id,
    status: "draft" as const,
    url: `${ctx.origin}/drafts/${draft.id}`,
    passedChecks: check.pass,
    reasons: check.reasons,
    note: "Saved in GTMx as a draft. Nothing was sent: the seller reviews it and sends it from Outlook or LinkedIn.",
  };
}

// ---------------------------------------------------------------- log_touch

export const LogInput = z.object({
  contactId: uuid,
  channel: z.enum(["call", "linkedin", "meeting", "note"]),
  summary: z.string().trim().min(3).max(1000).describe("What happened, in one or two sentences"),
  date: z.iso.date().optional().describe("YYYY-MM-DD; default today"),
});

/** Logs a touch on the account timeline (and memory). Never sends anything. */
export async function logTouch(ctx: ToolCtx, input: z.input<typeof LogInput>) {
  const l = LogInput.parse(input);
  const now = ctx.now ?? new Date();
  const [c] = await ctx.db.select({ id: S.contacts.id, accountId: S.contacts.accountId, fullName: S.contacts.fullName }).from(S.contacts).where(eq(S.contacts.id, l.contactId));
  if (!c?.accountId) throw new HttpError(404, "Contact not found or not linked to an account");
  const occurredAt = l.date ? new Date(`${l.date}T12:00:00Z`) : now;
  if (occurredAt.getTime() > now.getTime() + 86_400_000) throw new HttpError(400, "The date cannot be in the future");
  const summary = l.summary.replace(/\s+/g, " ").trim();
  const direction = l.channel === "call" || l.channel === "linkedin" ? "outbound" : "internal";
  const label = { call: "Call", linkedin: "LinkedIn message", meeting: "Meeting", note: "Note" }[l.channel];
  const ts = occurredAt.toISOString();
  const row = await ctx.db.transaction(async (tx) => {
    const [i] = await tx
      .insert(S.interactions)
      .values({ accountId: c.accountId, channel: l.channel, direction, occurredAt, subject: `${label} (logged from Claude)`, body: summary, summary: summary.slice(0, 200) })
      .returning({ id: S.interactions.id });
    await tx.insert(S.interactionContacts).values({ interactionId: i.id, contactId: c.id, role: l.channel === "meeting" ? "attendee" : "to" });
    const bump = (col: typeof S.contacts.lastTouchAt | typeof S.accounts.lastTouchAt) => sql`greatest(coalesce(${col}, ${ts}::timestamptz), ${ts}::timestamptz)`;
    await tx.update(S.contacts).set({ lastTouchAt: bump(S.contacts.lastTouchAt) }).where(eq(S.contacts.id, c.id));
    await tx.update(S.accounts).set({ lastTouchAt: bump(S.accounts.lastTouchAt) }).where(eq(S.accounts.id, c.accountId!));
    await tx.insert(S.accountMemory).values({ accountId: c.accountId!, sourceInteractionId: i.id, entry: `${ts.slice(0, 10)} ${label} with ${c.fullName}: ${summary}` });
    return i;
  });
  return { interactionId: row.id, accountId: c.accountId, url: `${ctx.origin}/accounts/${c.accountId}`, note: "Logged on the account timeline." };
}
