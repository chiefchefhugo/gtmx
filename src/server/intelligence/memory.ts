import { and, eq } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { extractKeyDates, type KeyDate } from "./dates";

/** Inbound categories where a mentioned future date means "contact me then". */
const DATE_CATEGORIES = new Set(["not_now", "out_of_office", "reply_neutral", "reply_positive", "objection"]);

export type MemoryUpdate = {
  accountId: string;
  contactId: string | null;
  interactionId: string;
  direction: "outbound" | "inbound";
  category: string;
  summary: string;
  /** Display names or emails of the people on the message. */
  who: string;
  occurredAt: Date;
  subject?: string | null;
  body?: string | null;
  /** Dates the classifier found (already resolved). Merged with the deterministic extractor. */
  datesMentioned?: KeyDate[];
  /** stream: inbound. Record the memory line only; the key date waits for review. */
  noKeyDate?: boolean;
};

export function memoryEntry(u: Pick<MemoryUpdate, "occurredAt" | "direction" | "who" | "summary" | "category">): string {
  const verb = u.direction === "outbound" ? "Sent to" : "Reply from";
  const tag = u.direction === "inbound" && u.category && !["reply_neutral", "other"].includes(u.category) ? ` [${u.category}]` : "";
  return `${u.occurredAt.toISOString().slice(0, 10)} ${verb} ${u.who}${tag}: ${u.summary}`;
}

/** Classifier dates first, then extracted ones; future only, one per date, in that order. */
export function mergeDates(classifier: KeyDate[], text: string, occurredAt: Date): KeyDate[] {
  const today = occurredAt.toISOString().slice(0, 10);
  const out: KeyDate[] = [];
  for (const d of [...classifier, ...extractKeyDates(text, occurredAt)]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || d.date < today) continue;
    if (out.some((o) => o.date === d.date)) continue;
    out.push(d);
  }
  return out;
}

/**
 * Runs after an interaction is classified: appends one account_memory entry
 * (append-only; never updates or deletes) and, for replies that ask to be
 * contacted later, records the earliest mentioned date in key_dates.
 * Idempotent per interaction for the key date.
 */
export async function updateAccountMemory(db: Db, u: MemoryUpdate): Promise<{ memoryId: string; dates: KeyDate[]; keyDateId: string | null }> {
  const [mem] = await db
    .insert(S.accountMemory)
    .values({ accountId: u.accountId, sourceInteractionId: u.interactionId, entry: memoryEntry(u) })
    .returning({ id: S.accountMemory.id });

  const dates = mergeDates(u.datesMentioned ?? [], `${u.subject ?? ""}\n${u.body ?? ""}`, u.occurredAt);
  let keyDateId: string | null = null;
  if (!u.noKeyDate && u.direction === "inbound" && DATE_CATEGORIES.has(u.category) && dates.length) {
    const [existing] = await db
      .select({ id: S.keyDates.id })
      .from(S.keyDates)
      .where(and(eq(S.keyDates.accountId, u.accountId), eq(S.keyDates.sourceInteractionId, u.interactionId)))
      .limit(1);
    if (existing) keyDateId = existing.id;
    else {
      const d = [...dates].sort((a, b) => a.date.localeCompare(b.date))[0];
      const reason = u.category === "out_of_office" ? `Back from leave (“${d.phrase}”)` : `Asked to reconnect (“${d.phrase}”)`;
      const [row] = await db
        .insert(S.keyDates)
        .values({ accountId: u.accountId, contactId: u.contactId, date: d.date, reason, sourceInteractionId: u.interactionId })
        .returning({ id: S.keyDates.id });
      keyDateId = row.id;
    }
  }
  return { memoryId: mem.id, dates, keyDateId };
}
