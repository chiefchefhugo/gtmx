/** View models for the Today screen. Built from the back end Dashboard by view.ts. */

export type DueItem = {
  id: string;
  accountId: string;
  when: string; // "3 days late", "4 Jan"
  big: string; // large numeral: "3", "4"
  unit: string; // under it: "days late", "Jan", "Today"
  overdue: boolean;
  who: string;
  org: string;
  what: string; // one line, plain
  tag: "Overdue" | "Warm" | "Promised" | "Nurture";
};

export type Suggestion = {
  id: string;
  accountId: string;
  signal: string; // "Driver", "New role", "Opened twice"
  org: string;
  who: string;
  why: string;
  // people stream: set when the move comes from the scoring (contactId may be null for old rows).
  contactId?: string | null;
  channel?: "email" | "linkedin" | "call";
  angle?: string;
};

export type Weekly = { touches: number; goal: number; meetings: number; replies: number; streak: number };

export type TeamRequest = {
  id: string;
  accountId: string;
  text: string;
  meta: string;
};

export type Teammate = {
  id: string;
  initials: string;
  name: string;
  role: string;
  requests: TeamRequest[];
};

export type Call = {
  id: string;
  accountId: string;
  day: string;
  title: string;
  meta: string;
  who: string; // short label for the day timeline
  isToday: boolean;
  hour: number | null; // London local hour as a fraction, e.g. 15.5
};

export type NextMove = { headline: string; why: string; href: string; cta: string };

export type PipelineStage = { key: string; label: string; hint: string; count: number };

/** stream: inbound. A sent email with no reply past the gap. */
export type NoReplyRow = {
  id: string; // thread key
  interactionId: string;
  accountId: string;
  contactId: string;
  who: string;
  org: string;
  subject: string;
  days: number; // business days since sent
  sent: string; // "9 Dec"
  href: string; // /drafts/new?contactId=…&angle=follow_up&replyTo=…
};

/** stream: inbound. Mail waiting in the Review tray. */
export type ReviewRow = {
  id: string;
  accountId: string | null;
  org: string;
  subject: string;
  when: string;
  reason: string;
  suspicious: boolean;
  hiddenRemoved: boolean;
  /** Safe changes that can be applied with one tap (memory, key date, follow-up, unsubscribe). */
  safe: string[];
  /** Contact detail changes, each confirmed on its own. */
  contactChanges: { field: "contact_email" | "contact_phone"; value: string; label: string }[];
  payment: boolean;
};

export type TodayData = {
  dateLabel: string;
  dayNum: string;
  weekday: string;
  month: string;
  greeting: string;
  nextMove: NextMove | null;
  stats: { label: string; short: string; value: number; urgent?: boolean }[];
  due: DueItem[];
  suggestions: Suggestion[];
  team: Teammate[];
  calls: Call[];
  pipeline: PipelineStage[];
  // stream: inbound
  noReply: NoReplyRow[];
  review: ReviewRow[];
};

