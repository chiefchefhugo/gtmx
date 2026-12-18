import type { Stage } from "@/lib/types";

export const CALL_OUTCOMES = ["connected", "voicemail", "no_answer", "meeting_booked"] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const OUTCOME_LABELS: Record<CallOutcome, string> = {
  connected: "Connected",
  voicemail: "Voicemail",
  no_answer: "No answer",
  meeting_booked: "Meeting booked",
};

/** What the parser proposes from a transcript. Everything is editable on the review screen. */
export type ParsedCall = {
  outcome: CallOutcome;
  summary: string;
  nextStep: string | null;
  /** "Call me back after the summer": reconnect date, YYYY-MM-DD, with the phrase it came from. */
  keyDate: { date: string; phrase: string } | null;
  /** Meeting booked only: proposed meeting date and optional local time. */
  meeting: { date: string; time: string | null } | null;
  stage: Stage | null;
};
