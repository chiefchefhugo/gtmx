import { STAGES, type Dashboard } from "@/lib/types";
import type { DueItem, PipelineStage, TodayData } from "./types";

export type * from "./types";

const TZ = "Europe/London";
const DAY = 86_400_000;

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...opts });
const dayMonth = fmt({ day: "numeric", month: "short" });
const weekdayDay = fmt({ weekday: "short", day: "numeric" });
const time = fmt({ hour: "2-digit", minute: "2-digit" });
const longDate = fmt({ weekday: "long", day: "numeric", month: "long" });
const dueDay = fmt({ weekday: "short" });

const toDate = (d: Date | string) => (d instanceof Date ? d : new Date(d));

/** Whole calendar days from a to b (positive when b is later). */
function daysBetween(a: Date, b: Date) {
  const start = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((start(b) - start(a)) / DAY);
}

function whenLabel(date: Date, now: Date): { when: string; overdue: boolean } {
  const diff = daysBetween(now, date);
  if (diff < 0) return { when: diff === -1 ? "1 day late" : `${-diff} days late`, overdue: true };
  if (diff === 0) return { when: "Today", overdue: false };
  if (diff === 1) return { when: "Tomorrow", overdue: false };
  return { when: dayMonth.format(date), overdue: false };
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

const STAGE_SHORT: Record<string, { label: string; hint: string }> = {
  booked: { label: "Booked", hint: "Meeting in the diary" },
  held: { label: "Held", hint: "Call happened, no deal yet" },
  opportunity: { label: "Opportunity", hint: "Real interest shown" },
  proposal: { label: "Proposal", hint: "Offer sent" },
  won: { label: "Won", hint: "Signed" },
};

/** Shape the back end Dashboard into the one-line-per-item Today view. */
export function toTodayView(d: Dashboard, now = new Date()): TodayData {
  const keyDateItems: (DueItem & { sort: number })[] = d.keyDates.map((k) => {
    const date = toDate(k.date);
    const w = whenLabel(date, now);
    return {
      id: `kd-${k.id}`,
      accountId: k.accountId ?? "",
      when: w.when,
      overdue: w.overdue,
      who: k.contactName ?? k.accountName ?? "Unknown",
      org: k.contactName ? (k.accountName ?? "") : "",
      what: k.reason,
      tag: w.overdue ? "Overdue" : "Warm",
      sort: date.getTime(),
    };
  });

  const taskItems: (DueItem & { sort: number })[] = d.due.map((t) => {
    const date = t.dueAt ? toDate(t.dueAt) : now;
    const w = whenLabel(date, now);
    return {
      id: `t-${t.id}`,
      accountId: t.accountId ?? "",
      when: w.when,
      overdue: t.overdue,
      who: t.contactName ?? t.accountName ?? t.title,
      org: t.contactName ? (t.accountName ?? "") : "",
      what: t.title,
      tag: t.overdue ? "Overdue" : t.type === "follow_up" ? "Promised" : "Nurture",
      sort: date.getTime(),
    };
  });

  // Overdue first (oldest first), then by date.
  const due = [...keyDateItems, ...taskItems].sort(
    (a, b) => Number(b.overdue) - Number(a.overdue) || a.sort - b.sort,
  );

  const requestCount = d.teamRequests.reduce((n, g) => n + g.tasks.length, 0);
  const pipeline: PipelineStage[] = STAGES.filter((s) => s !== "lost").map((s) => ({
    key: s,
    label: STAGE_SHORT[s].label,
    hint: STAGE_SHORT[s].hint,
    count: d.pipeline[s] ?? 0,
  }));
  const openDeals = (d.pipeline.opportunity ?? 0) + (d.pipeline.proposal ?? 0);
  const overdueCount = due.filter((x) => x.overdue).length;

  return {
    dateLabel: longDate.format(now),
    stats: [
      { label: overdueCount ? `Due, ${overdueCount} late` : "Due back", short: "Due", value: due.length, urgent: overdueCount > 0 },
      { label: "Team requests", short: "Team", value: requestCount },
      { label: "Meetings this week", short: "Calls", value: d.meetings.length },
      { label: "Open opportunities", short: "Open", value: openDeals },
    ],
    due: due.map(({ sort: _sort, ...x }) => x),
    suggestions: d.suggested.map((s) => ({
      id: `s-${s.accountId}`,
      accountId: s.accountId,
      signal: s.signal ?? "Suggested",
      org: s.accountName,
      who: [s.contactName, s.contactTitle].filter(Boolean).join(", "),
      why: s.reason,
    })),
    team: d.teamRequests.map((g) => ({
      id: g.teammate.id,
      initials: initials(g.teammate.name),
      name: g.teammate.name,
      role: "Account owner",
      requests: g.tasks.map((t) => ({
        id: t.id,
        accountId: t.accountId ?? "",
        text: t.title,
        meta: [t.dueAt ? `Due ${dueDay.format(toDate(t.dueAt))}` : null, t.context ?? t.accountName].filter(Boolean).join(" · "),
      })),
    })),
    calls: d.meetings.map((m) => ({
      id: m.id,
      accountId: m.accountId ?? "",
      day: m.meetingAt ? weekdayDay.format(toDate(m.meetingAt)) : "",
      title: [m.contactName, m.accountName].filter(Boolean).join(" · "),
      meta: [m.meetingAt ? time.format(toDate(m.meetingAt)) : null, m.nextStep].filter(Boolean).join(" · "),
    })),
    pipeline,
  };
}
