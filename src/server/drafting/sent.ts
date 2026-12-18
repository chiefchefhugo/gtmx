/**
 * "Mark as sent": the human sent the message from Outlook or LinkedIn; GTMx
 * records it. Logs an outbound interaction, fingerprints it for anti-repetition,
 * appends account memory, bumps last-touch dates and optionally sets a follow-up key date.
 */
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import { fingerprint } from "./fingerprint";

export type MarkSentOptions = {
  subject?: string | null;
  text?: string;
  /** ISO date (yyyy-mm-dd) for the follow-up key date, or null for none. */
  followUp?: { date: string; reason?: string } | null;
  now?: Date;
};

export async function markSent(db: Db, id: string, o: MarkSentOptions = {}) {
  const now = o.now ?? new Date();
  const [d] = await db.select().from(S.drafts).where(eq(S.drafts.id, id));
  if (!d) throw new HttpError(404, "Draft not found");
  if (d.status !== "draft") throw new HttpError(409, d.status === "sent" ? "Already marked as sent" : "This draft was discarded");
  if (!d.accountId) throw new HttpError(409, "Draft has no account");
  const subject = o.subject !== undefined ? o.subject : d.subject;
  const text = (o.text ?? d.text).replace(/\n*\[STUB[^\]]*\]\s*$/, "").trimEnd();
  if (o.followUp && !/^\d{4}-\d{2}-\d{2}$/.test(o.followUp.date)) throw new HttpError(400, "followUp.date must be yyyy-mm-dd");

  const [contact] = d.contactId ? await db.select().from(S.contacts).where(eq(S.contacts.id, d.contactId)) : [];
  const [me] = await db.select({ id: S.teammates.id }).from(S.teammates).where(eq(S.teammates.isMe, true)).limit(1);
  const fp = fingerprint(text, d.angle);
  const [{ n: priorTouches }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(S.interactions)
    .where(sql`${S.interactions.accountId} = ${d.accountId} and ${S.interactions.direction} = 'outbound'`);
  const channelLabel = d.channel === "linkedin" ? "LinkedIn note" : d.channel === "call" ? "Call" : "Email";
  const who = contact?.fullName ?? "contact";
  const summary = `${channelLabel} to ${who}${d.angle ? ` (${d.angle.replace(/_/g, " ")})` : ""}: ${subject ?? fp.phrases[0]?.slice(0, 80) ?? ""}`.slice(0, 200);

  return db.transaction(async (tx) => {
    // review: claim the draft first so a double tap (or two devices) cannot log the same message twice.
    // A concurrent second call waits on this row lock, then finds no "draft" row and gets 409 (rolled back).
    const [claimed] = await tx
      .update(S.drafts)
      .set({ status: "sent" })
      .where(and(eq(S.drafts.id, id), eq(S.drafts.status, "draft")))
      .returning({ id: S.drafts.id });
    if (!claimed) throw new HttpError(409, "Already marked as sent");
    const [interaction] = await tx
      .insert(S.interactions)
      .values({
        accountId: d.accountId,
        channel: d.channel,
        direction: "outbound",
        occurredAt: now,
        subject: d.channel === "email" ? subject : null,
        body: text,
        summary,
        language: d.language,
        category: priorTouches > 0 ? "follow_up" : "first_touch",
        tags: ["gtmx-draft"],
        loggedById: me?.id ?? null,
      })
      .returning();
    if (contact) await tx.insert(S.interactionContacts).values({ interactionId: interaction.id, contactId: contact.id, role: d.channel === "call" ? "attendee" : "to" });

    const [fpRow] = await tx
      .insert(S.messageFingerprints)
      .values({ interactionId: interaction.id, accountId: d.accountId, ...fp })
      .returning();

    await tx.insert(S.accountMemory).values({ accountId: d.accountId!, entry: `${now.toISOString().slice(0, 10)}: ${summary}`, sourceInteractionId: interaction.id });

    const touch = sql`greatest(coalesce(last_touch_at, 'epoch'::timestamptz), ${now.toISOString()}::timestamptz)`;
    await tx.update(S.accounts).set({ lastTouchAt: touch }).where(eq(S.accounts.id, d.accountId!));
    if (contact) await tx.update(S.contacts).set({ lastTouchAt: touch }).where(eq(S.contacts.id, contact.id));

    let keyDate: typeof S.keyDates.$inferSelect | null = null;
    if (o.followUp) {
      [keyDate] = await tx
        .insert(S.keyDates)
        .values({
          accountId: d.accountId!,
          contactId: contact?.id ?? null,
          date: o.followUp.date,
          reason: o.followUp.reason?.trim() || `Follow up with ${who}${subject ? `: ${subject}` : ""}`.slice(0, 200),
          sourceInteractionId: interaction.id,
        })
        .returning();
    }

    const [draft] = await tx
      .update(S.drafts)
      .set({ status: "sent", subject, finalText: text, sentInteractionId: interaction.id })
      .where(eq(S.drafts.id, id))
      .returning();
    return { draft, interaction, fingerprint: fpRow, keyDate };
  });
}
