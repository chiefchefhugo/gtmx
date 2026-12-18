/**
 * Campaign shapes and labels shared by the server and the UI.
 * Pure data, no server imports, safe in client components.
 */

export type ItemState = "queued" | "drafted" | "sent" | "skipped";
export type CampaignStatus = "draft" | "active" | "paused" | "done";

/** Why a row is not in the queue. Hard rules can never be overridden. */
export type ExclusionCode =
  | "unsubscribed"
  | "bounced"
  | "left"
  | "no_email"
  | "no_contact"
  | "min_gap"
  | "recent"
  | "no_reply"
  | "on_hold"
  | "manual";

export const HARD_EXCLUSIONS: ReadonlySet<ExclusionCode> = new Set(["unsubscribed", "bounced", "left", "no_email", "no_contact"]);
export const isOverridable = (code: ExclusionCode | string | null | undefined) => !!code && !HARD_EXCLUSIONS.has(code as ExclusionCode);

/** Short labels for the ledger's exclusion column and the counts line. */
export const EXCLUSION_LABELS: Record<ExclusionCode, string> = {
  unsubscribed: "Unsubscribed",
  bounced: "Bounced",
  left: "Left the company",
  no_email: "No email address",
  no_contact: "No people on file",
  min_gap: "Inside your gap",
  recent: "Recently in touch",
  no_reply: "Awaiting a reply",
  on_hold: "On hold",
  manual: "Left out by you",
};

export type Exclusion = { code: ExclusionCode; note: string; overridable: boolean };

/** Custom audience filter (the same fields as the Accounts ledger filters). */
export type AudienceFilterInput = {
  countries?: string[];
  industries?: string[];
  sizeBands?: string[];
  ownerIds?: string[];
  statuses?: ("prospect" | "engaged")[];
  starred?: boolean;
};

export type AudienceSpec = { driverId?: string | null; filter?: AudienceFilterInput | null };

export type AudienceRow = {
  accountId: string;
  accountName: string;
  country: string | null;
  contactId: string | null;
  contactName: string | null;
  contactTitle: string | null;
  /** Why this person: "Best of 3 · Finance, C-level". */
  contactReason: string | null;
  whyNow: string;
  score: number;
  people: number;
  exclusion: Exclusion | null;
};

export type AudiencePreview = {
  rows: AudienceRow[];
  counts: { accounts: number; included: number; people: number; excluded: number; byReason: Partial<Record<ExclusionCode, number>> };
  driver: { id: string; name: string; label: string; date: string | null; daysAway: number | null } | null;
  /** Suggested campaign name. */
  name: string;
  /** True when the audience was cut at the cap. */
  capped: boolean;
};

export type Progress = { total: number; sent: number; skipped: number; drafted: number; queued: number; replies: number; meetings: number };

/** "12 of 48 sent · 3 replies · 1 meeting". */
export function progressLine(p: Pick<Progress, "total" | "sent" | "replies" | "meetings">): string {
  const parts = [`${p.sent} of ${p.total} sent`, `${p.replies} ${p.replies === 1 ? "reply" : "replies"}`, `${p.meetings} ${p.meetings === 1 ? "meeting" : "meetings"}`];
  return parts.join(" · ");
}

export const STATUS_LABELS: Record<CampaignStatus, string> = { draft: "Draft", active: "Running", paused: "Paused", done: "Done" };

let names: Intl.DisplayNames | null = null;
export function countryLabel(code: string | null | undefined): string {
  if (!code) return "Unknown";
  names ??= new Intl.DisplayNames("en", { type: "region" });
  try {
    return names.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}
