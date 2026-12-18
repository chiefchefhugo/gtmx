import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import type { CalendarEvent, M365Provider } from "../integrations/m365/types";
import { createOpportunity, updateOpportunity } from "../queries/pipeline";

export type MeetingSyncReport = {
  events: number;
  created: number;
  updated: number;
  /** booked -> held because the end time passed. */
  held: number;
  /** Events with no external attendee we know. */
  unmatched: number;
  /** Internal-only or cancelled events. */
  ignored: number;
  /** Matched an account that already has a later-stage deal, so nothing was created. */
  skipped: number;
};

type Match = { accountId: string; contactId: string | null };

/** Attendee email to contact (preferred) or to an account by its domains. */
async function matchAttendees(db: Db, addresses: string[]): Promise<Match | null> {
  if (addresses.length === 0) return null;
  const people = await db
    .select({ id: S.contacts.id, accountId: S.contacts.accountId, email: S.contacts.email })
    .from(S.contacts)
    .where(inArray(sql`lower(${S.contacts.email})`, addresses));
  for (const a of addresses) {
    const p = people.find((x) => x.email?.toLowerCase() === a && x.accountId);
    if (p) return { accountId: p.accountId!, contactId: p.id };
  }
  for (const a of addresses) {
    const domain = a.split("@")[1];
    if (!domain) continue;
    const [acc] = await db
      .select({ id: S.accounts.id })
      .from(S.accounts)
      .where(sql`${domain} = any(${S.accounts.domains})`)
      .limit(1);
    if (acc) return { accountId: acc.id, contactId: null };
  }
  return null;
}

/**
 * Calendar to pipeline. For each event with an external attendee we know: an opportunity at "booked",
 * moved to "held" once the end time has passed (with a meeting interaction for the timeline).
 * Idempotent by event id (opportunities.source_event_id, interactions.source_message_id), so it can run on every page load.
 */
export async function syncMeetings(
  db: Db,
  m365: Pick<M365Provider, "me" | "listEvents">,
  opts: { start: Date; end: Date; now?: Date },
): Promise<MeetingSyncReport> {
  const now = opts.now ?? new Date();
  const [me, events] = await Promise.all([m365.me(), m365.listEvents(opts.start.toISOString(), opts.end.toISOString())]);
  const internal = new Set(me.tenantDomains.map((d) => d.toLowerCase()));
  const mine = me.email.toLowerCase();
  const report: MeetingSyncReport = { events: events.length, created: 0, updated: 0, held: 0, unmatched: 0, ignored: 0, skipped: 0 };

  for (const ev of events) {
    const external = [...new Set(ev.attendees.filter((a) => a.type !== "resource").map((a) => a.address.toLowerCase()))].filter(
      (a) => a !== mine && !internal.has(a.split("@")[1] ?? ""),
    );
    if (ev.isCancelled || external.length === 0) {
      report.ignored++;
      continue;
    }
    const start = new Date(ev.start);
    const ended = new Date(ev.end).getTime() <= now.getTime();

    const [existing] = await db.select().from(S.opportunities).where(eq(S.opportunities.sourceEventId, ev.id));
    let oppId: string | null = null;
    let accountId: string | null = null;
    let contactId: string | null = null;

    if (existing) {
      accountId = existing.accountId;
      contactId = existing.contactId;
      oppId = existing.id;
      const patch: Parameters<typeof updateOpportunity>[2] = {};
      if (existing.meetingAt?.getTime() !== start.getTime()) patch.meetingAt = start;
      if (ended && existing.stage === "booked") patch.stage = "held";
      if (Object.keys(patch).length) {
        await updateOpportunity(db, existing.id, patch, { reason: "Calendar: meeting time passed" });
        if (patch.stage) report.held++;
        else report.updated++;
      }
    } else {
      const m = await matchAttendees(db, external);
      if (!m) {
        report.unmatched++;
        continue;
      }
      accountId = m.accountId;
      contactId = m.contactId;
      const open = await db
        .select()
        .from(S.opportunities)
        .where(and(eq(S.opportunities.accountId, m.accountId), notInArray(S.opportunities.stage, ["won", "lost"])));
      // A booking made by hand (e.g. logged on a call) gets the event id instead of a duplicate.
      const manual = open.find((o) => o.stage === "booked" && !o.sourceEventId);
      if (manual) {
        await db.update(S.opportunities).set({ sourceEventId: ev.id, meetingAt: start, contactId: manual.contactId ?? m.contactId }).where(eq(S.opportunities.id, manual.id));
        oppId = manual.id;
        if (ended) {
          await updateOpportunity(db, manual.id, { stage: "held" }, { reason: "Calendar: meeting time passed" });
          report.held++;
        } else report.updated++;
      } else if (open.some((o) => o.stage === "opportunity" || o.stage === "proposal")) {
        report.skipped++;
      } else {
        const opp = await createOpportunity(db, {
          accountId: m.accountId,
          contactId: m.contactId,
          stage: ended ? "held" : "booked",
          meetingAt: start,
          nextStep: null,
        });
        await db.update(S.opportunities).set({ sourceEventId: ev.id }).where(eq(S.opportunities.id, opp.id));
        oppId = opp.id;
        report.created++;
      }
    }

    // A held meeting appears on the account timeline once (unique source_message_id).
    if (ended && accountId && oppId) {
      const [row] = await db
        .insert(S.interactions)
        .values({
          accountId,
          channel: "meeting",
          direction: "outbound",
          occurredAt: start,
          subject: ev.subject || "Meeting",
          summary: `Meeting held${ev.subject ? `: ${ev.subject}` : ""}`,
          sourceMessageId: `event:${ev.id}`,
        })
        .onConflictDoNothing()
        .returning({ id: S.interactions.id });
      if (row && contactId) await db.insert(S.interactionContacts).values({ interactionId: row.id, contactId, role: "attendee" });
    }
  }
  return report;
}
