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
  signal: string; // "Mandate", "New role", "Opened twice"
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
};

