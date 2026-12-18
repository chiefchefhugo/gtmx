import { and, desc, eq, notInArray, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import { createOpportunity, updateOpportunity } from "../queries/pipeline";
import { londonToUtc } from "./parse";
import { OUTCOME_LABELS, type CallOutcome } from "./types";
import type { Stage } from "@/lib/types";

export type LogCallInput = {
  accountId: string;
  contactId?: string | null;
  outcome: CallOutcome;
  summary: string;
  nextStep?: string | null;
  transcript?: string | null;
  keyDate?: { date: string; reason?: string | null } | null;
  /** Meeting booked: date (YYYY-MM-DD) and optional London wall time (HH:MM). */
  meeting?: { date: string; time?: string | null } | null;
  /** Stage to move or create an opportunity at. Meeting booked implies "booked". */
  stage?: Exclude<Stage, "won" | "lost"> | null;
  occurredAt?: Date;
  loggedById?: string | null;
};

const ORDER: Stage[] = ["booked", "held", "opportunity", "proposal"];
const rank = (s: Stage) => ORDER.indexOf(s);

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Saves a reviewed call note: interaction (channel call), account memory line, key date, a follow-up
 * task for the next step and, when a stage applies, an opportunity (created or moved forward, with history).
 * Never sends anything.
 */
export async function logCall(db: Db, input: LogCallInput) {
  const [acc] = await db.select({ id: S.accounts.id, name: S.accounts.name }).from(S.accounts).where(eq(S.accounts.id, input.accountId));
  if (!acc) throw new HttpError(404, "Account not found");
  let contactName: string | null = null;
  if (input.contactId) {
    const [c] = await db
      .select({ fullName: S.contacts.fullName, accountId: S.contacts.accountId })
      .from(S.contacts)
      .where(eq(S.contacts.id, input.contactId));
    if (!c || c.accountId !== input.accountId) throw new HttpError(400, "Contact does not belong to this account");
    contactName = c.fullName;
  }
  const occurredAt = input.occurredAt ?? new Date();
  const summary = input.summary.replace(/\s+/g, " ").trim();
  const stage: Stage | null = input.outcome === "meeting_booked" ? "booked" : (input.stage ?? null);
  const meetingAt = input.meeting ? londonToUtc(input.meeting.date, input.meeting.time ?? null) : null;
  const nextStep = input.nextStep?.replace(/\s+/g, " ").trim() || null;
  const label = OUTCOME_LABELS[input.outcome];

  const saved = await db.transaction(async (tx) => {
    const [interaction] = await tx
      .insert(S.interactions)
      .values({
        accountId: input.accountId,
        channel: "call",
        direction: "outbound",
        occurredAt,
        subject: `Call: ${label.toLowerCase()}`,
        body: input.transcript?.trim() || summary,
        summary,
        outcome: input.outcome,
        loggedById: input.loggedById ?? null,
      })
      .returning();
    if (input.contactId) {
      await tx.insert(S.interactionContacts).values({ interactionId: interaction.id, contactId: input.contactId, role: "to" });
      await tx.update(S.contacts).set({ lastTouchAt: sql`greatest(coalesce(${S.contacts.lastTouchAt}, ${occurredAt.toISOString()}::timestamptz), ${occurredAt.toISOString()}::timestamptz)` }).where(eq(S.contacts.id, input.contactId));
    }
    await tx
      .update(S.accounts)
      .set({ lastTouchAt: sql`greatest(coalesce(${S.accounts.lastTouchAt}, ${occurredAt.toISOString()}::timestamptz), ${occurredAt.toISOString()}::timestamptz)` })
      .where(eq(S.accounts.id, input.accountId));

    const entry = `${isoDay(occurredAt)} Call with ${contactName ?? acc.name} [${input.outcome}]: ${summary}${nextStep ? ` Next: ${nextStep}` : ""}`;
    const [mem] = await tx.insert(S.accountMemory).values({ accountId: input.accountId, sourceInteractionId: interaction.id, entry }).returning({ id: S.accountMemory.id });

    let keyDateId: string | null = null;
    if (input.keyDate) {
      const [k] = await tx
        .insert(S.keyDates)
        .values({
          accountId: input.accountId,
          contactId: input.contactId ?? null,
          date: input.keyDate.date,
          reason: input.keyDate.reason?.trim() || "Reconnect (asked on a call)",
          sourceInteractionId: interaction.id,
        })
        .returning({ id: S.keyDates.id });
      keyDateId = k.id;
    }

    let taskId: string | null = null;
    if (nextStep) {
      const due = input.keyDate ? new Date(`${input.keyDate.date}T09:00:00Z`) : new Date(occurredAt.getTime() + 2 * 86_400_000);
      const [t] = await tx
        .insert(S.tasks)
        .values({ type: "follow_up", title: nextStep, context: `From call, ${isoDay(occurredAt)}`, dueAt: due, accountId: input.accountId, contactId: input.contactId ?? null, linkedInteractionId: interaction.id, source: "voice" })
        .returning({ id: S.tasks.id });
      taskId = t.id;
    }
    return { interaction, memoryId: mem.id, keyDateId, taskId };
  });

  let opportunity = null;
  if (stage) {
    const [open] = await db
      .select()
      .from(S.opportunities)
      .where(and(eq(S.opportunities.accountId, input.accountId), notInArray(S.opportunities.stage, ["won", "lost"])))
      .orderBy(desc(S.opportunities.updatedAt))
      .limit(1);
    const why = `Call: ${summary}`.slice(0, 280);
    if (!open) {
      opportunity = await createOpportunity(db, { accountId: input.accountId, contactId: input.contactId ?? null, stage, meetingAt, nextStep });
    } else {
      const patch: Parameters<typeof updateOpportunity>[2] = {};
      if (rank(stage) > rank(open.stage)) patch.stage = stage;
      if (meetingAt && stage === "booked") patch.meetingAt = meetingAt;
      if (nextStep) patch.nextStep = nextStep;
      if (input.contactId && !open.contactId) patch.contactId = input.contactId;
      opportunity = Object.keys(patch).length ? await updateOpportunity(db, open.id, patch, { reason: why }) : open;
    }
  }
  return { ...saved, opportunity };
}
