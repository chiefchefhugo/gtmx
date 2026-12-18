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

const dayOnly = fmt({ day: "numeric" });
const monthShort = fmt({ month: "short" });
const monthLong = fmt({ month: "long" });
const weekdayLong = fmt({ weekday: "long" });
const hourParts = fmt({ hour: "numeric", minute: "numeric", hourCycle: "h23" });

function whenLabel(date: Date, now: Date): { when: string; overdue: boolean; big: string; unit: string } {
  const diff = daysBetween(now, date);
  if (diff < 0)
    return { when: diff === -1 ? "1 day late" : `${-diff} days late`, overdue: true, big: String(-diff), unit: "late" };
  const big = dayOnly.format(date);
  if (diff === 0) return { when: "Today", overdue: false, big, unit: "Today" };
  if (diff === 1) return { when: "Tomorrow", overdue: false, big, unit: "Tomorrow" };
  return { when: dayMonth.format(date), overdue: false, big, unit: monthShort.format(date) };
}

function londonHour(d: Date) {
  const p = hourParts.formatToParts(d);
  const h = Number(p.find((x) => x.type === "hour")?.value ?? 0);
  const m = Number(p.find((x) => x.type === "minute")?.value ?? 0);
  return h + m / 60;
}

const NUMBERS = ["No one", "One person", "Two people", "Three people", "Four people", "Five people", "Six people", "Seven people", "Eight people", "Nine people"];

/** "Follow up with Acme Oy" → "Follow up" when the row already shows Acme Oy. */
export function stripOrg(text: string, org?: string | null) {
  if (!org) return text;
  const esc = org.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`\\s+(?:with|at|for)\\s+${esc}\\b`, "i"), "").trim() || text;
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
/** ownerName: the seller's first name for the greeting (Settings profile, else the "me" teammate). */
export function toTodayView(d: Dashboard, now = new Date(), ownerName?: string): TodayData {
  const keyDateItems: (DueItem & { sort: number })[] = d.keyDates.map((k) => {
    const date = toDate(k.date);
    const w = whenLabel(date, now);
    return {
      id: `kd-${k.id}`,
      accountId: k.accountId ?? "",
      when: w.when,
      overdue: w.overdue,
      big: w.big,
      unit: w.unit,
      who: k.contactName ?? k.accountName ?? "Unknown",
      org: k.contactName ? (k.accountName ?? "") : "",
      what: stripOrg(k.reason, k.accountName),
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
      big: w.big,
      unit: w.unit,
      who: t.contactName ?? t.accountName ?? t.title,
      org: t.contactName ? (t.accountName ?? "") : "",
      what: stripOrg(t.title, t.accountName),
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

  const calls = d.meetings.map((m) => {
    const at = m.meetingAt ? toDate(m.meetingAt) : null;
    return {
      id: m.id,
      accountId: m.accountId ?? "",
      day: at ? weekdayDay.format(at) : "",
      title: [m.contactName, m.accountName].filter(Boolean).join(" · "),
      meta: [at ? time.format(at) : null, m.nextStep].filter(Boolean).join(" · "),
      who: (m.contactName ?? m.accountName ?? "").split(" ")[0],
      isToday: at ? daysBetween(now, at) === 0 : false,
      hour: at ? londonHour(at) : null,
    };
  });
  const callsToday = calls.filter((c) => c.isToday).length;

  // Greeting: one plain sentence about what is waiting.
  const lead = due[0];
  const waiting = due.length;
  const late = overdueCount;
  const hourNow = londonHour(now);
  const hello = hourNow < 12 ? "Good morning" : hourNow < 18 ? "Good afternoon" : "Good evening";
  const parts = [
    waiting === 0
      ? "Nobody is waiting on you."
      : `${waiting < NUMBERS.length ? NUMBERS[waiting] : waiting + " people"} ${waiting === 1 ? "is" : "are"} waiting on you${late ? `, ${late === 1 ? "one" : late} of them late` : ""}.`,
    callsToday ? `${callsToday === 1 ? "One call" : `${callsToday} calls`} today.` : "No calls today.",
  ];

  const nextMove = lead
    ? {
        headline: lead.overdue ? `Get back to ${lead.who}${lead.org ? ` at ${lead.org}` : ""}.` : `${lead.who}${lead.org ? `, ${lead.org}` : ""}.`,
        why: `${lead.what}${lead.overdue ? ` ${lead.when.charAt(0).toUpperCase() + lead.when.slice(1)}.` : ""}`,
        href: lead.accountId ? `/accounts/${lead.accountId}` : "/",
        cta: "Open account",
      }
    : d.suggested[0]
      ? {
          headline: `Write to ${d.suggested[0].contactName ?? d.suggested[0].accountName}.`,
          why: d.suggested[0].reason,
          href: `/accounts/${d.suggested[0].accountId}`,
          cta: "Open account",
        }
      : null;

  return {
    dateLabel: longDate.format(now),
    dayNum: dayOnly.format(now),
    weekday: weekdayLong.format(now),
    month: monthLong.format(now),
    greeting: `${hello}${ownerName ? `, ${ownerName}` : ""}. ${parts.join(" ")}`,
    nextMove,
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
      contactId: s.contactId,
      channel: s.channel,
      angle: s.angle,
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
    calls,
    pipeline,
    // stream: inbound
    noReply: (d.noReply ?? []).map((n) => ({
      id: n.threadKey,
      interactionId: n.interactionId,
      accountId: n.accountId,
      contactId: n.contactId,
      who: n.contactName,
      org: n.accountName,
      subject: n.subject?.trim() || "(no subject)",
      days: n.businessDays,
      sent: dayMonth.format(toDate(n.sentAt)),
      href: `/drafts/new?contactId=${n.contactId}&angle=follow_up&replyTo=${n.interactionId}`,
    })),
    review: (d.review ?? []).map((r) => ({
      id: r.id,
      accountId: r.accountId,
      org: r.accountName ?? "Unmatched sender",
      subject: r.subject?.trim() || "(no subject)",
      when: dayMonth.format(toDate(r.occurredAt)),
      reason: r.reason,
      suspicious: r.suspicious,
      hiddenRemoved: r.hiddenRemoved,
      safe: r.proposals.filter((p) => ["memory", "key_date", "follow_up", "do_not_contact"].includes(p.field)).map((p) => p.field),
      contactChanges: r.proposals
        .filter((p): p is typeof p & { field: "contact_email" | "contact_phone"; value: string } => (p.field === "contact_email" || p.field === "contact_phone") && !!p.value)
        .map((p) => ({ field: p.field, value: p.value, label: p.field === "contact_email" ? `Use ${p.value}` : `Use ${p.value}` })),
      payment: r.proposals.some((p) => p.field === "payment"),
    })),
  };
}
