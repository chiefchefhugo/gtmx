/**
 * AI boundary, shaped after the intelligence layer spec. The real
 * implementation calls the Anthropic API (Haiku 5.5 for classification,
 * Opus 5.5 for drafts); the stub is deterministic and offline.
 */
export type MessageCategory =
  | "first_touch"
  | "follow_up"
  | "reply_positive"
  | "reply_neutral"
  | "objection"
  | "referral"
  | "not_now"
  | "unsubscribe"
  | "out_of_office"
  | "meeting_logistics"
  | "other";

export type Classification = {
  direction: "outbound" | "inbound";
  category: MessageCategory;
  objectionType?: "timing" | "budget" | "incumbent_vendor" | "no_need" | "wrong_person" | "other";
  datesMentioned: { date: string; phrase: string }[];
  peopleMentioned: { name: string; role?: string; email?: string }[];
  summary: string; // one line, <= 20 words, English
  language: "en" | "fi" | "other";
  confidence: number; // 0..1
};

export type ClassifyInput = {
  direction: "outbound" | "inbound";
  subject: string;
  uniqueBody: string;
  previousSummaries: string[];
  accountId?: string | null;
};

export type DraftInput = {
  accountId: string;
  contactName: string;
  contactTitle?: string | null;
  language: "en" | "fi";
  channel: "email" | "linkedin" | "call";
  styleCard: string;
  facts: { id: string; claim: string }[];
  memory: string[];
  doNotRepeat: string[];
  products: { name: string; oneLiner: string }[];
  slots?: string[];
  steer?: string;
};

export type DraftOutput =
  | {
      status: "ok";
      subject: string;
      body: string;
      angleUsed: string;
      factIds: string[];
      pastInteractionsReferenced: string[];
      noteForSeller: string;
      model: string;
    }
  | { status: "needs_research"; missing: string[]; model: string };

export interface AiProvider {
  readonly mode: "stub" | "anthropic";
  classify(input: ClassifyInput): Promise<Classification>;
  draft(input: DraftInput): Promise<DraftOutput>;
}
