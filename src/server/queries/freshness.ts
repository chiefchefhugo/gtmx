/** Contact freshness: who is probably stale and worth a quiet "check". Additive, never blocks anything. */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";

const DAY = 86_400_000;
const STALE_MONTHS = 18;

export type StaleReason = "bounced" | "left" | "auto_reply" | "inactive";
export type StaleContact = { contactId: string; accountId: string | null; name: string; title: string | null; reason: StaleReason; label: string };

const LEFT_RE = /\b(no longer (with|working|employed|at)|has left (the )?(company|organi[sz]ation)|is no longer|left the company|ei ole enää)\b/i;

export const REASON_LABEL: Record<StaleReason, string> = {
  bounced: "Email bounced",
  left: "Marked as left",
  auto_reply: "Auto-reply says they have left",
  inactive: "No activity for 18 months",
};

export const looksLikeLeft = (text: string | null | undefined) => !!text && LEFT_RE.test(text);

/** Pure rule: the strongest reason a contact looks stale, or null. */
export function staleReason(
  c: { status: "active" | "left" | "bounced"; createdAt: Date; lastVerifiedAt: Date | null; lastTouchAt: Date | null },
  signals: { leftAutoReply: boolean; lastInteractionAt: Date | null },
  now: Date,
): StaleReason | null {
  if (c.status === "bounced") return "bounced";
  if (c.status === "left") return "left";
  if (signals.leftAutoReply) return "auto_reply";
  const cutoff = now.getTime() - STALE_MONTHS * 30.44 * DAY;
  const latest = Math.max(c.createdAt.getTime(), c.lastVerifiedAt?.getTime() ?? 0, c.lastTouchAt?.getTime() ?? 0, signals.lastInteractionAt?.getTime() ?? 0);
  return latest < cutoff ? "inactive" : null;
}

/** Stale contacts, optionally for one account (the dossier queue). Customers and disqualified accounts are skipped. */
export async function getStaleContacts(db: Db, opts: { accountId?: string; now?: Date; limit?: number } = {}): Promise<StaleContact[]> {
  const now = opts.now ?? new Date();
  const rows = await db
    .select({ c: S.contacts, status: S.accounts.status })
    .from(S.contacts)
    .leftJoin(S.accounts, eq(S.accounts.id, S.contacts.accountId))
    .where(opts.accountId ? eq(S.contacts.accountId, opts.accountId) : sql`true`);
  const live = rows.filter((r) => r.status !== "disqualified");
  if (!live.length) return [];

  const ids = live.map((r) => r.c.id);
  const inter = await db
    .select({
      contactId: S.interactionContacts.contactId,
      at: S.interactions.occurredAt,
      direction: S.interactions.direction,
      category: S.interactions.category,
      text: sql<string>`coalesce(${S.interactions.summary}, '') || ' ' || coalesce(${S.interactions.body}, '')`,
    })
    .from(S.interactionContacts)
    .innerJoin(S.interactions, eq(S.interactions.id, S.interactionContacts.interactionId))
    .where(and(inArray(S.interactionContacts.contactId, ids)));
  const per = new Map<string, { last: Date | null; left: boolean }>();
  for (const i of inter) {
    const p = per.get(i.contactId) ?? { last: null, left: false };
    if (!p.last || i.at > p.last) p.last = i.at;
    if (i.direction === "inbound" && (i.category === "out_of_office" || i.category === null || i.category === "other") && looksLikeLeft(i.text)) p.left = true;
    per.set(i.contactId, p);
  }

  const out: StaleContact[] = [];
  for (const { c } of live) {
    const p = per.get(c.id);
    const reason = staleReason(c, { leftAutoReply: p?.left ?? false, lastInteractionAt: p?.last ?? null }, now);
    if (reason) out.push({ contactId: c.id, accountId: c.accountId, name: c.fullName, title: c.title, reason, label: REASON_LABEL[reason] });
  }
  const order: Record<StaleReason, number> = { auto_reply: 0, bounced: 1, left: 2, inactive: 3 };
  out.sort((a, b) => order[a.reason] - order[b.reason] || a.name.localeCompare(b.name));
  return out.slice(0, opts.limit ?? 200);
}
