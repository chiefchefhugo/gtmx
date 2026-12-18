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
  /** Set by real providers. Optional so the stub stays valid. */
  model?: string;
  usage?: AiUsage;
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
  products: { name: string; oneLiner: string; proofPoints?: string[] }[];
  slots?: string[];
  steer?: string;
  // drafts stream: optional context, additive. Providers may ignore any of these.
  /** Company name without legal suffix, e.g. "Kuljetus Virtanen". */
  accountName?: string;
  accountIndustry?: string | null;
  /** Requested angle id (driver, peer_proof, ap_pain, erp, follow_up) or undefined to let the model choose. */
  angle?: string;
  /**
   * Business drivers or key events that apply to the account (from the drivers table and the
   * account's triggers only): the only dates the draft may cite. Null date = ongoing.
   */
  drivers?: { name: string; label: string; date: string | null; phase?: string | null; countries?: string[]; countryName?: string | null; entityName?: string | null }[];
  /** Past interactions the draft may reference by id (pastInteractionsReferenced). */
  pastInteractions?: { id: string; date: string; channel: string; direction: string; summary: string }[];
  /** Openings of recent sent messages the draft must not echo (quality gate retry passes the failing one first). */
  avoidOpenings?: string[];
  /** Why the previous attempt was rejected by the quality gate, for the retry. */
  retryReason?: string;
  /** Changes on every regenerate so a deterministic provider can vary its output. */
  variation?: number;
  /** Seller's sign-off name. */
  senderName?: string;
  /** onboarding stream: what the seller sells, in their own words (one line). Beats any example in the prompts. */
  sellerOffer?: string;
  // Optional, additive (intelligence stream). Providers must cope with them missing.
  /** Account name/industry/country, so the opener can be account-specific. */
  account?: { name: string; industry?: string | null; country?: string | null };
  /** Latest research brief text, if any. */
  researchBrief?: string;
  /** Angles used in earlier messages to this account, newest first. The drafter rotates away from them. */
  recentAngles?: string[];
  /** Finnish register. Default formal (te/Teidän) unless memory says the contact uses sinä. */
  formality?: "formal" | "informal";
  /** false marks a batch/background draft, refused first when the monthly budget is spent. */
  essential?: boolean;
  // stream: inbound. Follow-up to an email of the seller's that got no reply (No reply on Today).
  /** The unanswered email. The draft refers to it naturally, adds one new point and never repeats its opening. */
  replyTo?: { id: string; date: string; subject: string; body: string; opening: string; businessDaysAgo: number };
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
      usage?: AiUsage;
    }
  | { status: "needs_research"; missing: string[]; model: string; usage?: AiUsage };

/** Token usage of one provider call (summed over retries/repairs). Never contains content. */
export type AiUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
};

/** Style-card learning input: the user's own sent emails (outbound), newest first. */
export type StyleCardInput = {
  emails: { subject: string; body: string; language?: string | null }[];
  /** Deterministic stats computed first (see intelligence/style.ts); the model refines, never contradicts, them. */
  stats: Record<string, unknown>;
  currentCard?: string | null;
};
export type StyleCardOutput = { card: string; model: string; usage?: AiUsage };

export type ResearchBriefInput = {
  accountId: string;
  accountName: string;
  country?: string | null;
  facts: { id: string; claim: string; sourceUrl?: string | null; foundAt: string }[];
  products: { name: string; oneLiner: string }[];
};
export type ResearchBriefOutput =
  | { status: "ok"; text: string; pitchAngle: string; factIds: string[]; model: string; usage?: AiUsage }
  | { status: "needs_research"; missing: string[]; model: string; usage?: AiUsage };

export interface AiProvider {
  readonly mode: "stub" | "anthropic";
  classify(input: ClassifyInput): Promise<Classification>;
  draft(input: DraftInput): Promise<DraftOutput>;
  /** Optional: providers without it get the deterministic style card. */
  styleCard?(input: StyleCardInput): Promise<StyleCardOutput>;
  /** Optional: providers without it get the deterministic fact-list brief. */
  researchBrief?(input: ResearchBriefInput): Promise<ResearchBriefOutput>;
}
