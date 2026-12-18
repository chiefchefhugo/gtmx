import { and, arrayOverlaps, between, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { FREEMAIL, normalizeEmail, splitName } from "../lib/normalize";
import type { M365Provider, MailMessage } from "../integrations/m365/types";
import { getAi } from "../integrations/ai";
import { stubAi } from "../integrations/ai/stub";
import { updateAccountMemory } from "../intelligence/memory";
import { guardInboundChanges, inspectInbound, sanitiseInbound, type InboundProposal, type InboundSecurity } from "../security/inbound";

const DAY = 86_400_000;
/** Inbound categories that are sales-related enough to land in the Review tray when unmatched. */
const REVIEWABLE = new Set(["reply_positive", "reply_neutral", "objection", "referral", "not_now", "meeting_logistics"]);

export type IngestOutcome =
  | { status: "duplicate" }
  /** Outbound mail already logged by "Mark as sent": the message id was attached to that interaction. */
  | { status: "attached"; interactionId: string; accountId: string }
  | { status: "internal" }
  | { status: "dropped"; reason: string }
  | { status: "review"; interactionId: string }
  | { status: "logged"; interactionId: string; accountId: string };

export type SyncReport = { folder: string; fetched: number; logged: number; review: number; skipped: number };

/**
 * Pull new mail from both folders and log prospect mail against accounts.
 * Matching runs without AI first (exact email, then domain, then thread), as the intelligence spec says.
 */
export async function syncMail(db: Db, m365: M365Provider, now = new Date()): Promise<SyncReport[]> {
  const me = await m365.me();
  const reports: SyncReport[] = [];
  for (const folder of ["sentitems", "inbox"] as const) {
    const key = `m365:delta:${folder}`;
    const [state] = await db.select().from(S.syncState).where(eq(S.syncState.key, key));
    const delta = await m365.mailDelta(folder, state?.value ?? null);
    const r: SyncReport = { folder, fetched: delta.messages.length, logged: 0, review: 0, skipped: 0 };
    for (const msg of delta.messages) {
      const out = await ingestMessage(db, msg, me, now);
      if (out.status === "logged") r.logged++;
      else if (out.status === "review") r.review++;
      else r.skipped++;
    }
    await db
      .insert(S.syncState)
      .values({ key, value: delta.deltaLink })
      .onConflictDoUpdate({ target: S.syncState.key, set: { value: delta.deltaLink } });
    reports.push(r);
  }
  return reports;
}

/** Subject for matching: strips any run of reply/forward prefixes (Re:, Fw:, Fwd:, VS:, VL:, SV:, AW:, WG:, TR:) and spacing. */
export function normalizeSubject(subject: string | null | undefined): string {
  let s = (subject ?? "").normalize("NFC").trim();
  const prefix = /^(?:re|fw|fwd|vs|vl|sv|aw|wg|tr|r)\s*(?:\[\d+\])?\s*:\s*/i;
  while (prefix.test(s)) s = s.replace(prefix, "");
  return s.replace(/\s+/g, " ").toLowerCase();
}

/**
 * "Mark as sent" logs an outbound interaction without a message id. When the same
 * email later arrives from Sent Items, find that interaction (same account, a
 * matching contact when it has any, same normalised subject, within 3 days).
 */
async function findMarkedSent(db: Db, accountId: string, contactIds: string[], subject: string, at: Date): Promise<string | null> {
  const key = normalizeSubject(subject);
  const rows = await db
    .select({ id: S.interactions.id, subject: S.interactions.subject, occurredAt: S.interactions.occurredAt })
    .from(S.interactions)
    .where(
      and(
        eq(S.interactions.accountId, accountId),
        eq(S.interactions.direction, "outbound"),
        eq(S.interactions.channel, "email"),
        isNull(S.interactions.sourceMessageId),
        between(S.interactions.occurredAt, new Date(at.getTime() - 3 * DAY), new Date(at.getTime() + 3 * DAY)),
      ),
    );
  const candidates = rows
    .filter((r) => normalizeSubject(r.subject) === key)
    .sort((a, b) => Math.abs(a.occurredAt.getTime() - at.getTime()) - Math.abs(b.occurredAt.getTime() - at.getTime()));
  for (const c of candidates) {
    const linked = await db.select({ contactId: S.interactionContacts.contactId }).from(S.interactionContacts).where(eq(S.interactionContacts.interactionId, c.id));
    if (linked.length === 0 || linked.some((l) => contactIds.includes(l.contactId))) return c.id;
  }
  return null;
}

export async function ingestMessage(
  db: Db,
  msg: MailMessage,
  me: { email: string; tenantDomains: string[] },
  now = new Date(),
): Promise<IngestOutcome> {
  const [dupe] = await db
    .select({ id: S.interactions.id })
    .from(S.interactions)
    .where(eq(S.interactions.sourceMessageId, msg.internetMessageId));
  if (dupe) return { status: "duplicate" };

  const myEmail = me.email.toLowerCase();
  const internal = (e: string) => me.tenantDomains.includes(e.split("@")[1]);
  const from = normalizeEmail(msg.from.address);
  const direction: "outbound" | "inbound" = from === myEmail ? "outbound" : "inbound";
  const people = (direction === "outbound" ? [...msg.toRecipients, ...msg.ccRecipients] : [msg.from])
    .map((a) => ({ name: a.name, email: normalizeEmail(a.address) }))
    .filter((a): a is { name: string | undefined; email: string } => !!a.email && !internal(a.email));
  if (people.length === 0) return { status: "internal" };

  // 1. Exact contact match.
  const emails = people.map((p) => p.email);
  const known = await db.select().from(S.contacts).where(inArray(S.contacts.email, emails));
  let accountId = known.find((c) => c.accountId)?.accountId ?? null;

  // 2. Domain match against account domains.
  if (!accountId) {
    const domains = [...new Set(emails.map((e) => e.split("@")[1]).filter((d) => !FREEMAIL.has(d)))];
    if (domains.length) {
      const [acc] = await db
        .select({ id: S.accounts.id })
        .from(S.accounts)
        .where(arrayOverlaps(S.accounts.domains, domains))
        .limit(1);
      accountId = acc?.id ?? null;
    }
  }

  // 3. Thread match: a reply in a conversation already linked to an account inherits it.
  if (!accountId && msg.conversationId) {
    const [prev] = await db
      .select({ accountId: S.interactions.accountId })
      .from(S.interactions)
      .where(and(eq(S.interactions.conversationId, msg.conversationId), sql`${S.interactions.accountId} is not null`))
      .limit(1);
    accountId = prev?.accountId ?? null;
  }

  // 4. Already logged by "Mark as sent": attach the message id instead of a second row (and skip the AI call).
  if (accountId && direction === "outbound") {
    const existingId = await findMarkedSent(db, accountId, known.map((c) => c.id), msg.subject, new Date(msg.sentDateTime));
    if (existingId) {
      await db
        .update(S.interactions)
        .set({ sourceMessageId: msg.internetMessageId, conversationId: msg.conversationId, inReplyTo: msg.inReplyTo ?? null })
        .where(eq(S.interactions.id, existingId));
      return { status: "attached", interactionId: existingId, accountId };
    }
  }

  // stream: inbound. Visible text only before anything reaches the model (critic S-1).
  // Inbound mail is also checked for prompt-injection and payment-change wording.
  let subject = msg.subject;
  let bodyText: string;
  let security: InboundSecurity | null = null;
  if (direction === "inbound") {
    const check = inspectInbound({ subject: msg.subject, body: msg.uniqueBody, contentType: msg.uniqueBodyType });
    subject = check.subject;
    bodyText = check.text;
    security = check.security;
  } else {
    bodyText = sanitiseInbound(msg.uniqueBody, msg.uniqueBodyType).text;
  }
  const suspicious = !!security?.suspicious;

  const prevSummaries = accountId
    ? (
        await db
          .select({ s: S.interactions.summary })
          .from(S.interactions)
          .where(and(eq(S.interactions.accountId, accountId), eq(S.interactions.needsReview, false)))
          .orderBy(sql`${S.interactions.occurredAt} desc`)
          .limit(2)
      ).map((r) => r.s ?? "")
    : [];
  const clsInput = { direction, subject, uniqueBody: bodyText, previousSummaries: prevSummaries, accountId };
  // A message that tries to instruct an AI is never shown to the model: the offline rules classify it.
  const cls = suspicious ? await stubAi.classify(clsInput) : await getAi(db).classify(clsInput);

  const occurredAt = new Date(msg.sentDateTime);
  const base = {
    channel: "email" as const,
    direction,
    occurredAt,
    subject,
    body: bodyText,
    summary: suspicious ? `Held for review: ${security!.reasons[0].toLowerCase()}` : cls.summary,
    category: cls.category,
    objectionType: cls.objectionType ?? null,
    confidence: cls.confidence,
    language: cls.language,
    sourceMessageId: msg.internetMessageId,
    conversationId: msg.conversationId,
    inReplyTo: msg.inReplyTo ?? null,
    inboundSecurity: security,
  };

  if (!accountId) {
    if (direction === "inbound" && (REVIEWABLE.has(cls.category) || suspicious)) {
      const reviewReason = suspicious ? `Possible instructions to an AI: ${security!.reasons.join("; ")}` : "No matching account";
      // review: a concurrent sync may have logged the same message meanwhile (unique source_message_id).
      const [row] = await db
        .insert(S.interactions)
        .values({ ...base, needsReview: true, reviewReason })
        .onConflictDoNothing({ target: S.interactions.sourceMessageId })
        .returning({ id: S.interactions.id });
      if (!row) return { status: "duplicate" };
      return { status: "review", interactionId: row.id };
    }
    return { status: "dropped", reason: "No matching account" };
  }

  // Contacts: use known ones, create the rest from real addresses seen in mail (never guessed).
  // Addresses come from the mail headers, never from the body text.
  const contactIds = known.map((c) => c.id);
  const missing = people.filter((p) => !known.some((k) => k.email === p.email));
  if (missing.length) {
    const created = await db
      .insert(S.contacts)
      .values(
        missing.map((p) => {
          const n = p.name ? splitName(p.name) : { firstName: null, lastName: null };
          return { accountId, email: p.email, fullName: p.name?.trim() || p.email, firstName: n.firstName, lastName: n.lastName, source: "mail" };
        }),
      )
      .onConflictDoNothing()
      .returning({ id: S.contacts.id });
    contactIds.push(...created.map((c) => c.id));
  }

  // What this message would change, split by the guard: sensitive fields and anything from a
  // suspicious message wait in the Review tray; memory, key dates and follow-ups apply now.
  const changes: InboundProposal[] = [
    { field: "memory", reason: "Add a line to the account memory" },
    ...(direction === "inbound" ? [{ field: "key_date" as const, reason: "Record a date they mentioned" }] : []),
    { field: "follow_up", reason: direction === "inbound" ? "Close the open follow-up" : "Set a follow-up" },
    ...(direction === "inbound" && cls.category === "unsubscribe" ? [{ field: "do_not_contact" as const, reason: "They asked not to be contacted" }] : []),
    ...(security?.proposals ?? []),
  ];
  const { apply, propose } = guardInboundChanges(changes, { suspicious });
  const proposals = propose.map((p) => ({ ...p, status: "pending" as const }));
  if (security) security.proposals = proposals.length ? proposals : undefined;
  const reviewReasons = [
    ...(suspicious ? [`Possible instructions to an AI: ${security!.reasons.join("; ")}`] : []),
    ...(!suspicious ? proposals.map((p) => p.reason) : []),
    ...(cls.confidence < 0.7 ? ["Low classification confidence"] : []),
  ];
  const needsReview = reviewReasons.length > 0;
  const [row] = await db
    .insert(S.interactions)
    .values({ ...base, inboundSecurity: security, accountId, needsReview, reviewReason: needsReview ? reviewReasons.join(" · ") : null })
    .onConflictDoNothing({ target: S.interactions.sourceMessageId })
    .returning({ id: S.interactions.id });
  // review: a concurrent sync logged this message first; nothing more to do.
  if (!row) return { status: "duplicate" };
  if (contactIds.length) {
    await db
      .insert(S.interactionContacts)
      .values(contactIds.map((contactId) => ({ interactionId: row.id, contactId, role: direction === "outbound" ? "to" : "from" })))
      .onConflictDoNothing();
  }

  await db.update(S.accounts).set({ lastTouchAt: sql`greatest(${S.accounts.lastTouchAt}, ${occurredAt.toISOString()}::timestamptz)` }).where(eq(S.accounts.id, accountId));
  if (contactIds.length) {
    await db
      .update(S.contacts)
      .set({ lastTouchAt: sql`greatest(${S.contacts.lastTouchAt}, ${occurredAt.toISOString()}::timestamptz)` })
      .where(inArray(S.contacts.id, contactIds));
  }

  const allowed = new Set(apply.map((c) => c.field));
  const ctx = { accountId, contactId: contactIds[0] ?? null, interactionId: row.id, direction, category: cls.category, occurredAt, now };
  if (allowed.has("memory")) {
    // Append-only account memory + key dates ("come back in January") — see src/server/intelligence/memory.ts.
    const who = people.map((p) => p.name || p.email).join(", ");
    await updateAccountMemory(db, {
      accountId,
      contactId: contactIds[0] ?? null,
      interactionId: row.id,
      direction,
      category: cls.category,
      summary: cls.summary,
      who,
      occurredAt,
      subject,
      body: bodyText,
      datesMentioned: allowed.has("key_date") || direction === "outbound" ? cls.datesMentioned : [],
      noKeyDate: !allowed.has("key_date") && direction === "inbound",
    });
  }
  await applyFollowUps(db, { ...ctx, closeOrSet: allowed.has("follow_up"), doNotContact: allowed.has("do_not_contact") });
  return { status: "logged", interactionId: row.id, accountId };
}

/** Outbound mail sets a follow-up; replies close it; unsubscribe blocks drafts. (Key dates: intelligence/memory.ts.) */
export async function applyFollowUps(
  db: Db,
  a: {
    accountId: string;
    contactId: string | null;
    interactionId: string;
    direction: "outbound" | "inbound";
    category: string;
    occurredAt: Date;
    now: Date;
    /** stream: inbound. false when the guard held the follow-up change for review. Default true. */
    closeOrSet?: boolean;
    /** stream: inbound. false when the guard held the unsubscribe for review. Default true. */
    doNotContact?: boolean;
  },
) {
  if (a.closeOrSet === false) {
    if (a.doNotContact && a.category === "unsubscribe" && a.contactId) await db.update(S.contacts).set({ doNotContact: true }).where(eq(S.contacts.id, a.contactId));
    return;
  }
  const openFollowUps = and(
    eq(S.tasks.accountId, a.accountId),
    eq(S.tasks.type, "follow_up"),
    eq(S.tasks.status, "open"),
    a.contactId ? eq(S.tasks.contactId, a.contactId) : sql`true`,
  );

  if (a.direction === "outbound") {
    const [profile] = await db.select({ days: S.voiceProfiles.defaultFollowUpDays }).from(S.voiceProfiles).limit(1);
    const due = new Date(a.occurredAt.getTime() + (profile?.days ?? 5) * DAY);
    const [existing] = await db.select({ id: S.tasks.id }).from(S.tasks).where(openFollowUps).limit(1);
    if (existing) {
      await db.update(S.tasks).set({ dueAt: due, linkedInteractionId: a.interactionId }).where(eq(S.tasks.id, existing.id));
    } else {
      const [acc] = await db.select({ name: S.accounts.name }).from(S.accounts).where(eq(S.accounts.id, a.accountId));
      await db.insert(S.tasks).values({
        type: "follow_up",
        title: `Follow up with ${acc?.name ?? "account"}`,
        dueAt: due,
        accountId: a.accountId,
        contactId: a.contactId,
        linkedInteractionId: a.interactionId,
        source: "auto",
      });
    }
    return;
  }

  // Inbound: a real reply closes the pending follow-up (out-of-office does not).
  if (a.category !== "out_of_office") {
    await db.update(S.tasks).set({ status: "done", completedAt: a.now }).where(openFollowUps);
  }
  if (a.category === "unsubscribe" && a.contactId && a.doNotContact !== false) {
    await db.update(S.contacts).set({ doNotContact: true }).where(eq(S.contacts.id, a.contactId));
  }
}
