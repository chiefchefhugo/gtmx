/**
 * Next-best-contact scoring. Pure and deterministic: signals in, ranked
 * suggestions out. Every point comes from a named component, so the reason
 * line is a faithful summary of why someone is on the list.
 */

const DAY = 86_400_000;

/** A business driver that applies to the account (from getAccountDrivers / driverMatches). Null date = ongoing. */
export type DriverSignal = { name: string; date: string | null; entityCount: number; countries: string[]; category?: string };
export type TriggerSignal = { type: "news" | "job_change" | "funding" | "other"; title: string; date: string | null };

export type ContactSignals = {
  contactId: string;
  accountId: string;
  accountName: string;
  contactName: string;
  title: string | null;
  function: string | null;
  seniority: string | null;
  status: "active" | "left" | "bounced";
  doNotContact: boolean;
  hasEmail: boolean;
  hasPhone: boolean;
  hasLinkedin: boolean;
  /** Latest touch we know of with this person, or the account when the person has none. */
  lastTouchAt: Date | null;
  lastOutboundAt: Date | null;
  lastInboundAt: Date | null;
  /** Outbound touch to anyone else at the same account. */
  accountLastOutboundAt: Date | null;
  outboundCount: number;
  replyCount: number;
  positiveReplyCount: number;
  meetingCount: number;
  /** Category of the newest inbound message, e.g. "unsubscribe", "not_now", "out_of_office". */
  lastInboundCategory: string | null;
  /** Do not suggest before this moment (not now, snooze). */
  holdUntil: Date | null;
  accountStarred: boolean;
  ownedByMe: boolean;
  accountStatus: "prospect" | "engaged" | "customer" | "paused" | "disqualified";
  drivers: DriverSignal[];
  triggers: TriggerSignal[];
  keyDate: { date: string; reason: string } | null;
  openTeamRequests: number;
  /** stream: inbound. Our latest email to this person got no reply within the gap (business days). */
  noReply?: { businessDays: number; subject: string | null } | null;
};

export type Feedback = { contactId: string; accountId: string | null; features: string[]; at: string };

export type ScoreConfig = {
  /** Never suggest someone we wrote to within this many business days. */
  minGapBusinessDays: number;
  /** Ideal days between touches when nothing else is going on. */
  cadenceDays: number;
  weights: typeof DEFAULT_WEIGHTS;
  feedback: Feedback[];
};

export const DEFAULT_WEIGHTS = {
  driver: 40,
  cadence: 15,
  engagement: 15,
  role: 10,
  keyDate: 15,
  starred: 5,
  owner: 4,
  team: 8,
  trigger: 8,
  /** Points removed per similar "not relevant" answer (decays over 90 days). */
  feedbackStep: 8,
  feedbackCap: 30,
  /** Someone else at the account was written to inside the gap. */
  crowding: 10,
  /** stream: inbound. Our email went unanswered past the gap: a modest nudge, not a driver. */
  noReply: 8,
};

export const DEFAULT_CONFIG: ScoreConfig = { minGapBusinessDays: 5, cadenceDays: 30, weights: DEFAULT_WEIGHTS, feedback: [] };

export type Component = { key: string; points: number; note: string };
export type Channel = "email" | "linkedin" | "call";

export type Suggestion = {
  contactId: string;
  accountId: string;
  accountName: string;
  contactName: string;
  contactTitle: string | null;
  score: number;
  signal: string;
  reason: string;
  channel: Channel;
  angle: string;
  components: Component[];
};

export type Excluded = { contactId: string; why: string };

// ---------- helpers ----------

export function businessDaysBetween(from: Date, to: Date): number {
  if (to <= from) return 0;
  // review: closed form (was a day-by-day loop, ~1,000 steps for a contact last touched years ago, per contact).
  // Weekdays in (fromDay, toDay]: whole weeks give 5 each, then walk the remaining 0-6 days.
  const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  const days = Math.round((end - start) / DAY);
  if (days <= 0) return 0;
  const weeks = Math.floor(days / 7);
  let n = weeks * 5;
  const wd0 = new Date(start).getUTCDay();
  for (let i = weeks * 7 + 1; i <= days; i++) {
    const wd = (wd0 + i) % 7;
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

const daysUntil = (iso: string, now: Date) => Math.round((Date.parse(iso.slice(0, 10)) - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / DAY);
const daysSince = (d: Date, now: Date) => Math.floor((now.getTime() - d.getTime()) / DAY);

let names: Intl.DisplayNames | null = null;
export function countryName(code: string) {
  names ??= new Intl.DisplayNames("en", { type: "region" });
  try {
    return names.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}


const relDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : n < 60 ? `in ${n} days` : `in ${Math.round(n / 30)} months`);
// review: one formatter and one collator for the module. Building an Intl object per contact made ranking
// 10,000 candidates take ~350 ms (Today at 3,000 accounts).
const MONTH_SHORT = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const monthName = (d: Date) => MONTH_SHORT.format(d);
const byText = new Intl.Collator().compare;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Features a "not relevant" answer teaches the score about. */
export function featuresOf(c: Pick<ContactSignals, "function" | "seniority" | "drivers" | "triggers" | "accountId">): string[] {
  const f = new Set<string>();
  if (c.function) f.add(`function:${c.function.toLowerCase()}`);
  if (c.seniority) f.add(`seniority:${c.seniority}`);
  for (const d of c.drivers) for (const k of d.countries) f.add(`country:${k.toUpperCase()}`);
  for (const t of c.triggers) f.add(`trigger:${t.type}`);
  f.add(`account:${c.accountId}`);
  return [...f];
}

const FIT_FUNCTIONS = ["finance", "tax", "accounts payable", "ap", "it", "accounting", "treasury"];
const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

/** Dated drivers peak in the last month; an ongoing driver counts as a steady, moderate reason. */
function driverUrgency(days: number | null) {
  if (days === null) return 0.3;
  if (days < 0) return 0;
  if (days <= 30) return 1;
  if (days <= 90) return 0.75;
  if (days <= 180) return 0.45;
  if (days <= 365) return 0.2;
  return 0;
}

/** Down-weight from earlier "not relevant" answers. Same contact is out entirely (handled by callers via holdUntil). */
export function feedbackPenalty(c: ContactSignals, cfg: ScoreConfig, now: Date): { points: number; hits: string[] } {
  const mine = new Set(featuresOf(c));
  let points = 0;
  const hits: string[] = [];
  for (const fb of cfg.feedback) {
    const age = daysSince(new Date(fb.at), now);
    if (age > 90 || age < 0) continue;
    const decay = 1 - age / 90;
    // The account itself counts half as much as a shared trait: it is the broader lesson that matters.
    const shared = fb.features.filter((x) => mine.has(x) && !x.startsWith("account:"));
    const sameAccount = fb.accountId === c.accountId;
    if (!shared.length && !sameAccount) continue;
    const weight = Math.min(1, shared.length * 0.5) + (sameAccount ? 0.5 : 0);
    points += cfg.weights.feedbackStep * weight * decay;
    hits.push(...shared);
  }
  return { points: Math.min(cfg.weights.feedbackCap, points), hits: [...new Set(hits)] };
}

// ---------- scoring ----------

export function scoreContact(c: ContactSignals, now: Date, cfg: ScoreConfig = DEFAULT_CONFIG): Suggestion | Excluded {
  const w = cfg.weights;
  const out = (why: string): Excluded => ({ contactId: c.contactId, why });

  // Hard exclusions: never suggest these people.
  if (c.doNotContact || c.lastInboundCategory === "unsubscribe") return out("unsubscribed");
  if (c.status === "bounced") return out("bounced");
  if (c.status === "left") return out("left company");
  if (c.accountStatus === "disqualified" || c.accountStatus === "paused") return out("account paused");
  if (c.holdUntil && c.holdUntil > now) return out("on hold");
  if (!c.hasEmail && !c.hasPhone && !c.hasLinkedin) return out("no way to reach");

  const awaitingReply = !!c.lastInboundAt && (!c.lastOutboundAt || c.lastInboundAt > c.lastOutboundAt) && c.lastInboundCategory !== "out_of_office" && daysSince(c.lastInboundAt, now) <= 21;

  // Never spam: minimum gap since our last outbound, unless they wrote to us and wait for an answer.
  if (c.lastOutboundAt && !awaitingReply && businessDaysBetween(c.lastOutboundAt, now) < cfg.minGapBusinessDays) return out("contacted recently");

  const comps: Component[] = [];
  const add = (key: string, points: number, note: string) => {
    if (points > 0.05) comps.push({ key, points: Math.round(points * 10) / 10, note });
  };

  // Driver urgency: the nearest business driver, weighted by how many entities it touches.
  let bestDriver: { d: DriverSignal; days: number | null; label: string } | null = null;
  let driverPts = 0;
  for (const d of c.drivers) {
    const days = d.date ? daysUntil(d.date, now) : null;
    const pts = w.driver * driverUrgency(days) * clamp(0.6 + 0.15 * d.entityCount);
    if (pts > driverPts) {
      driverPts = pts;
      bestDriver = { d, days, label: d.name };
    }
  }
  if (bestDriver) {
    const e = bestDriver.d.entityCount;
    add("driver", driverPts, `${bestDriver.label} ${bestDriver.days === null ? "(ongoing)" : relDays(bestDriver.days)}${e > 1 ? ` · ${e} entities` : ""}`);
  }

  // Cadence: how long since we touched them, relative to the follow-up rhythm.
  const touched = c.lastTouchAt;
  if (!touched) add("cadence", w.cadence * 0.8, "never contacted");
  else {
    const d = daysSince(touched, now);
    add("cadence", w.cadence * clamp(d / (cfg.cadenceDays * 1.5)), `no touch since ${monthName(touched)}${d > 300 ? ` ${touched.getUTCFullYear()}` : ""}`);
  }

  // Engagement.
  let eng = 0;
  if (awaitingReply) eng += 10;
  eng += Math.min(2, c.positiveReplyCount) * 3;
  eng += Math.min(2, c.replyCount - c.positiveReplyCount > 0 ? c.replyCount - c.positiveReplyCount : 0) * 1.5;
  eng += Math.min(1, c.meetingCount) * 3;
  const engNote = awaitingReply ? "reply waiting" : c.positiveReplyCount ? "replied positively" : c.meetingCount ? "met before" : "has replied before";
  add("engagement", Math.min(w.engagement, eng), engNote);

  // Role fit.
  const fn = (c.function ?? "").toLowerCase();
  let role = 0;
  if (FIT_FUNCTIONS.includes(fn)) role += 6;
  if (c.seniority === "c_level" || c.seniority === "vp") role += 4;
  else if (c.seniority === "director" || c.seniority === "head") role += 3;
  else if (c.seniority === "manager") role += 2;
  add("role", Math.min(w.role, role), [c.function, c.seniority === "c_level" ? "C-level" : null].filter(Boolean).join(" ") || "role fit");

  // Key date due (two weeks early, overdue counts in full).
  if (c.keyDate) {
    const d = daysUntil(c.keyDate.date, now);
    if (d <= 14) add("keyDate", w.keyDate * (d <= 0 ? 1 : 1 - d / 28), c.keyDate.reason);
  }

  if (c.accountStarred) add("starred", w.starred, "starred");
  if (c.ownedByMe) add("owner", w.owner, "yours");
  if (c.openTeamRequests > 0) add("team", w.team, c.openTeamRequests > 1 ? `${c.openTeamRequests} team requests` : "team request");

  let bestTrigger: TriggerSignal | null = null;
  for (const t of c.triggers) {
    if (!bestTrigger || (t.type === "job_change" && bestTrigger.type !== "job_change")) bestTrigger = t;
  }
  if (bestTrigger) add("trigger", w.trigger, bestTrigger.title);

  // stream: inbound. No reply: grows a little with the wait, capped at the weight.
  if (c.noReply) add("noReply", w.noReply * clamp(0.6 + c.noReply.businessDays / 25), `no reply in ${c.noReply.businessDays} working days`);

  let raw = comps.reduce((n, x) => n + x.points, 0);

  // Penalties.
  const penalties: Component[] = [];
  if (c.accountLastOutboundAt && c.lastOutboundAt?.getTime() !== c.accountLastOutboundAt.getTime() && businessDaysBetween(c.accountLastOutboundAt, now) < cfg.minGapBusinessDays) {
    penalties.push({ key: "crowding", points: -w.crowding, note: "someone else there was written to this week" });
  }
  if (c.lastInboundCategory === "out_of_office" && c.lastInboundAt && daysSince(c.lastInboundAt, now) < 14) {
    penalties.push({ key: "ooo", points: -10, note: "out of office" });
  }
  const fb = feedbackPenalty(c, cfg, now);
  if (fb.points > 0) penalties.push({ key: "feedback", points: -Math.round(fb.points * 10) / 10, note: "you marked similar people not relevant" });
  raw += penalties.reduce((n, x) => n + x.points, 0);

  const score = Math.max(0, Math.round(raw * 10) / 10);
  const all = [...comps, ...penalties];
  if (comps.length === 0 || score <= 0) return out("nothing stands out");

  // Reason: the three strongest positive notes.
  const ordered = [...comps].sort((a, b) => b.points - a.points);
  // Role and ownership are context, not news: they only appear when nothing else explains the pick.
  const news = ordered.filter((x) => x.key !== "role" && x.key !== "owner");
  const reason = cap((news.length >= 2 ? news : ordered).slice(0, 3).map((x) => x.note).join(" · "));
  const lead = awaitingReply ? "engagement" : ordered[0].key;

  const SIGNAL: Record<string, string> = { driver: "Driver", cadence: "Quiet", engagement: awaitingReply ? "Replied" : "Warm", role: "Fit", keyDate: "Promised", starred: "Starred", owner: "Yours", team: "Team", trigger: "News", noReply: "No reply" };

  return {
    contactId: c.contactId,
    accountId: c.accountId,
    accountName: c.accountName,
    contactName: c.contactName,
    contactTitle: c.title,
    score,
    signal: SIGNAL[lead] ?? "Suggested",
    reason,
    ...pickChannelAndAngle(c, lead, bestDriver, awaitingReply),
    components: all,
  };
}

export function pickChannelAndAngle(
  c: ContactSignals,
  lead: string,
  driver: { label: string; days: number | null } | null,
  awaitingReply: boolean,
): { channel: Channel; angle: string } {
  const unansweredEmails = c.outboundCount > 0 && c.replyCount === 0;
  let channel: Channel = c.hasEmail ? "email" : c.hasLinkedin ? "linkedin" : "call";
  if (awaitingReply && c.hasEmail) channel = "email";
  else if (unansweredEmails && c.outboundCount >= 2) channel = c.hasPhone && (c.seniority === "c_level" || c.seniority === "vp") ? "call" : c.hasLinkedin ? "linkedin" : channel;
  else if (lead === "driver" && driver && driver.days !== null && driver.days <= 30 && c.hasPhone && c.positiveReplyCount > 0) channel = "call";

  let angle: string;
  if (awaitingReply) angle = "Answer their reply";
  else if (lead === "keyDate" && c.keyDate) angle = c.keyDate.reason;
  else if (lead === "driver" && driver) angle = `${driver.label}: what changes for you`;
  else if (lead === "trigger" && c.triggers[0]) angle = c.triggers[0].title;
  else if (lead === "noReply" && c.noReply) angle = c.noReply.subject ? `Follow up: ${c.noReply.subject}` : "Short follow-up, one new point";
  else if (c.outboundCount > 0) angle = c.replyCount === 0 ? "Short follow-up, one new point" : "Pick up where you left off";
  else angle = "Introduction, one relevant fact";
  return { channel, angle };
}

/** Rank candidates; at most one person per account (the best fit) so three moves are three accounts. */
export function rankSuggestions(candidates: ContactSignals[], now: Date, cfg: ScoreConfig = DEFAULT_CONFIG, limit = 5) {
  const ranked: Suggestion[] = [];
  const excluded: Excluded[] = [];
  for (const c of candidates) {
    const r = scoreContact(c, now, cfg);
    if ("score" in r) ranked.push(r);
    else excluded.push(r);
  }
  ranked.sort((a, b) => b.score - a.score || byText(a.accountName, b.accountName) || byText(a.contactName, b.contactName));
  const seen = new Set<string>();
  const items: Suggestion[] = [];
  for (const s of ranked) {
    if (seen.has(s.accountId)) continue;
    seen.add(s.accountId);
    items.push(s);
    if (items.length >= limit) break;
  }
  return { items, excluded };
}
