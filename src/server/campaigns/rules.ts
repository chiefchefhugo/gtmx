/**
 * Audience rules, pure: who at an account a campaign should write to, and why a row is
 * left out. Reuses the next-best-contact score so the person a campaign picks is the
 * person Today would pick, and the same minimum gap applies.
 */
import { businessDaysBetween, scoreContact, type ContactSignals, type ScoreConfig, type Suggestion } from "../scoring/next";
import { HARD_EXCLUSIONS, type Exclusion, type ExclusionCode } from "./constants";

const DAY = 86_400_000;
const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export type RuleConfig = ScoreConfig & {
  /** Anyone at the account touched (either way) within this many days counts as "recently in touch". */
  recentDays: number;
};

const ex = (code: ExclusionCode, note: string): Exclusion => ({ code, note, overridable: !HARD_EXCLUSIONS.has(code) });
const daysAgo = (d: Date, now: Date) => Math.max(0, Math.floor((now.getTime() - d.getTime()) / DAY));
const ago = (n: number) => (n === 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`);

/** Why this person should not get a campaign message now, or null. Hard rules first. */
export function contactExclusion(c: ContactSignals, now: Date, cfg: RuleConfig): Exclusion | null {
  if (c.doNotContact || c.lastInboundCategory === "unsubscribe") return ex("unsubscribed", "Asked not to be contacted. Never overridden.");
  if (c.status === "bounced") return ex("bounced", "Their address bounced.");
  if (c.status === "left") return ex("left", "Has left the company.");
  if (!c.hasEmail) return ex("no_email", "No email address on file.");
  if (c.noReply) return ex("no_reply", `Your last email${c.noReply.subject ? ` (“${c.noReply.subject}”)` : ""} is unanswered after ${c.noReply.businessDays} working days. It is on Today's No reply list.`);
  if (c.lastOutboundAt) {
    const bd = businessDaysBetween(c.lastOutboundAt, now);
    if (bd < cfg.minGapBusinessDays) return ex("min_gap", `Written to ${ago(daysAgo(c.lastOutboundAt, now))}. Your minimum gap is ${cfg.minGapBusinessDays} working days.`);
  }
  if (c.lastInboundAt && daysAgo(c.lastInboundAt, now) < cfg.recentDays && c.lastInboundCategory !== "out_of_office") {
    return ex("recent", `They wrote ${ago(daysAgo(c.lastInboundAt, now))}. Answer them directly rather than with a campaign note.`);
  }
  if (c.lastOutboundAt && daysAgo(c.lastOutboundAt, now) < cfg.recentDays) return ex("recent", `Written to ${ago(daysAgo(c.lastOutboundAt, now))}.`);
  if (c.accountLastOutboundAt && businessDaysBetween(c.accountLastOutboundAt, now) < cfg.minGapBusinessDays) {
    return ex("recent", `A colleague of theirs was written to ${ago(daysAgo(c.accountLastOutboundAt, now))}.`);
  }
  if (c.holdUntil && c.holdUntil > now) return ex("on_hold", `On hold until ${short.format(c.holdUntil)}.`);
  return null;
}

/** Score for choosing between people at one account. Never refuses: exclusions are handled separately. */
export function fitScore(c: ContactSignals, now: Date, cfg: ScoreConfig): { score: number; s: Suggestion | null } {
  const relaxed: ContactSignals = { ...c, doNotContact: false, lastInboundCategory: c.lastInboundCategory === "unsubscribe" ? null : c.lastInboundCategory, status: "active", holdUntil: null, lastOutboundAt: null, accountLastOutboundAt: null, noReply: null, hasEmail: true };
  const r = scoreContact(relaxed, now, { ...cfg, minGapBusinessDays: 0 });
  return "score" in r ? { score: r.score, s: r } : { score: 0, s: null };
}

const ROLE_KEYS = new Set(["role"]);

/** "Finance, C-level" from the role component, else the title. */
function roleNote(s: Suggestion | null, c: ContactSignals): string | null {
  const role = s?.components.find((x) => ROLE_KEYS.has(x.key))?.note;
  const note = role && role !== "role fit" ? role.replace(/^./, (m) => m.toUpperCase()) : null;
  return note ?? c.title ?? null;
}

export type Pick = {
  contact: ContactSignals | null;
  score: number;
  suggestion: Suggestion | null;
  /** Why this person among the account's people. */
  reason: string | null;
  exclusion: Exclusion | null;
};

/**
 * The best person at one account. Eligible people win on score; when nobody is eligible the row
 * carries the softest exclusion (an overridable one if any person allows it) and the person
 * GTMx would write to if you include it anyway.
 */
export function pickForAccount(people: ContactSignals[], now: Date, cfg: RuleConfig): Pick {
  if (people.length === 0) return { contact: null, score: 0, suggestion: null, reason: null, exclusion: ex("no_contact", "No people on file for this account.") };
  const scored = people
    .map((c) => ({ c, x: contactExclusion(c, now, cfg), ...fitScore(c, now, cfg) }))
    .sort((a, b) => b.score - a.score || a.c.contactName.localeCompare(b.c.contactName));
  const of = people.length > 1 ? `Best of ${people.length}` : null;
  const eligible = scored.find((r) => !r.x);
  if (eligible) {
    return { contact: eligible.c, score: eligible.score, suggestion: eligible.s, reason: [of, roleNote(eligible.s, eligible.c)].filter(Boolean).join(" · ") || null, exclusion: null };
  }
  const soft = scored.find((r) => r.x!.overridable);
  const pick = soft ?? scored[0];
  return { contact: pick.c, score: pick.score, suggestion: pick.s, reason: [of, roleNote(pick.s, pick.c)].filter(Boolean).join(" · ") || null, exclusion: pick.x };
}

/** The "why now" line for a row: the campaign's driver first, then the strongest other reason. */
export function whyNowFor(driverLine: string | null, s: Suggestion | null): string {
  const notes = (s?.components ?? [])
    .filter((x) => x.points > 0 && x.key !== "role" && x.key !== "owner" && (driverLine ? x.key !== "driver" : true))
    .sort((a, b) => b.points - a.points)
    .map((x) => x.note);
  if (driverLine) return [driverLine, notes[0]].filter(Boolean).join(" · ");
  return notes.slice(0, 2).join(" · ").replace(/^./, (m) => m.toUpperCase()) || "In your audience";
}
