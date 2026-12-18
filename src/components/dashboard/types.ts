/** View models for the Today screen. Built from the back end Dashboard by view.ts. */

export type DueItem = {
  id: string;
  accountId: string;
  when: string; // "3 days late", "4 Jan"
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
};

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

export type Call = { id: string; accountId: string; day: string; title: string; meta: string };

export type PipelineStage = { key: string; label: string; hint: string; count: number };

export type TodayData = {
  dateLabel: string;
  stats: { label: string; short: string; value: number; urgent?: boolean }[];
  due: DueItem[];
  suggestions: Suggestion[];
  team: Teammate[];
  calls: Call[];
  pipeline: PipelineStage[];
};

