/**
 * Review tray (stream: inbound). Mail that could not be matched, was classified with low
 * confidence, looks like prompt injection, or asks for a sensitive change waits here.
 * Nothing an inbound email proposes is applied until the user accepts it.
 */
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import { updateAccountMemory } from "../intelligence/memory";
import { applyFollowUps } from "./ingest";
import type { InboundProposal } from "../security/inbound";

export type ReviewItem = typeof S.interactions.$inferSelect & { accountName: string | null };

export async function listReview(db: Db, limit = 100): Promise<ReviewItem[]> {
  const rows = await db
    .select({ i: S.interactions, accountName: S.accounts.name })
    .from(S.interactions)
    .leftJoin(S.accounts, eq(S.accounts.id, S.interactions.accountId))
    .where(eq(S.interactions.needsReview, true))
    .orderBy(desc(S.interactions.occurredAt))
    .limit(limit);
  return rows.map((r) => ({ ...r.i, accountName: r.accountName }));
}

export type ReviewDecision = {
  interactionId: string;
  /** Link to this account (required when the message has none). */
  accountId?: string | null;
  /** Proposal fields the user accepts; every other pending proposal is rejected. */
  accept?: InboundProposal["field"][];
  dismiss?: boolean;
};

/** Link, accept or reject proposals, or dismiss. Returns the updated row (null when dismissed). */
export async function resolveReview(db: Db, d: ReviewDecision, now = new Date()) {
  const [row] = await db.select().from(S.interactions).where(eq(S.interactions.id, d.interactionId));
  if (!row) throw new HttpError(404, "Not found");
  if (d.dismiss) {
    await db.delete(S.interactions).where(eq(S.interactions.id, row.id));
    return null;
  }
  const accountId = d.accountId ?? row.accountId;
  if (!accountId) throw new HttpError(400, "accountId is required unless dismissing");

  const accept = new Set(d.accept ?? []);
  const security = row.inboundSecurity;
  const proposals = (security?.proposals ?? []).map((p) => (p.status && p.status !== "pending" ? p : { ...p, status: accept.has(p.field) ? ("accepted" as const) : ("rejected" as const) }));
  const accepted = new Set(proposals.filter((p, i) => p.status === "accepted" && security?.proposals?.[i]?.status !== "accepted").map((p) => p.field));

  const [contactLink] = await db
    .select({ contactId: S.interactionContacts.contactId })
    .from(S.interactionContacts)
    .where(eq(S.interactionContacts.interactionId, row.id))
    .limit(1);
  const contactId = contactLink?.contactId ?? null;
  const direction = row.direction === "outbound" ? "outbound" : "inbound";

  if (accepted.has("memory") || accepted.has("key_date")) {
    const [c] = contactId ? await db.select({ name: S.contacts.fullName }).from(S.contacts).where(eq(S.contacts.id, contactId)) : [];
    await updateAccountMemory(db, {
      accountId,
      contactId,
      interactionId: row.id,
      direction,
      category: row.category ?? "other",
      summary: row.summary ?? row.subject ?? "",
      who: c?.name ?? "contact",
      occurredAt: row.occurredAt,
      subject: row.subject,
      body: row.body,
      noKeyDate: !accepted.has("key_date"),
    });
  }
  if (accepted.has("follow_up") || accepted.has("do_not_contact")) {
    await applyFollowUps(db, {
      accountId,
      contactId,
      interactionId: row.id,
      direction,
      category: row.category ?? "other",
      occurredAt: row.occurredAt,
      now,
      closeOrSet: accepted.has("follow_up"),
      doNotContact: accepted.has("do_not_contact"),
    });
  }
  // Contact details change only here, by the user's hand, and only to a value the email stated.
  for (const p of proposals) {
    if (p.status !== "accepted" || !accepted.has(p.field) || !contactId || !p.value) continue;
    if (p.field === "contact_email") await db.update(S.contacts).set({ email: p.value.toLowerCase(), lastVerifiedAt: now }).where(eq(S.contacts.id, contactId));
    if (p.field === "contact_phone") await db.update(S.contacts).set({ phone: p.value, lastVerifiedAt: now }).where(eq(S.contacts.id, contactId));
  }
  // payment / owner / stage: acknowledged only. GTMx never changes them from an email.

  const [updated] = await db
    .update(S.interactions)
    .set({
      accountId,
      needsReview: false,
      inboundSecurity: security ? { ...security, proposals: proposals.length ? proposals : undefined } : security,
    })
    .where(and(eq(S.interactions.id, row.id)))
    .returning();
  return updated;
}
