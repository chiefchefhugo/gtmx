/**
 * Shared domain types for UI and API. Type-only imports from the schema are
 * erased at build time, so this file is safe in client components.
 * Dates arrive as ISO strings over JSON; server components get Date objects.
 */
import type { InferSelectModel } from "drizzle-orm";
import type * as s from "@/server/db/schema";

export type Teammate = InferSelectModel<typeof s.teammates>;
export type Account = InferSelectModel<typeof s.accounts>;
export type AccountLocation = InferSelectModel<typeof s.accountLocations>;
export type Contact = InferSelectModel<typeof s.contacts>;
export type Interaction = InferSelectModel<typeof s.interactions>;
export type KeyDate = InferSelectModel<typeof s.keyDates>;
export type AccountFact = InferSelectModel<typeof s.accountFacts>;
export type AccountMemoryEntry = InferSelectModel<typeof s.accountMemory>;
export type ResearchBrief = InferSelectModel<typeof s.researchBriefs>;
export type Product = InferSelectModel<typeof s.products>;
export type Trigger = InferSelectModel<typeof s.triggers>;
export type Campaign = InferSelectModel<typeof s.campaigns>;
export type Draft = InferSelectModel<typeof s.drafts>;
export type Task = InferSelectModel<typeof s.tasks>;
export type Opportunity = InferSelectModel<typeof s.opportunities>;
export type VoiceProfile = InferSelectModel<typeof s.voiceProfiles>;
export type ImportJob = InferSelectModel<typeof s.importJobs>;

export type AccountStatus = Account["status"];
export type Channel = Interaction["channel"];
export type Stage = Opportunity["stage"];
export type Language = NonNullable<Contact["language"]>;

export const STAGES: readonly Stage[] = ["booked", "held", "opportunity", "proposal", "won", "lost"] as const;
export const STAGE_LABELS: Record<Stage, string> = {
  booked: "Meeting booked",
  held: "Meeting held",
  opportunity: "Opportunity",
  proposal: "Proposal",
  won: "Won",
  lost: "Lost",
};

/** Row in the accounts list (lean, for 3,000-row virtualised lists). */
export type AccountListItem = Pick<
  Account,
  "id" | "name" | "industry" | "hqCountry" | "sizeBand" | "status" | "starred" | "lastTouchAt" | "mandateScore"
> & {
  domain: string | null;
  ownerName: string | null;
  countries: string[];
  contactCount: number;
};

export type Page<T> = { items: T[]; nextCursor: string | null; total?: number };

export type TimelineItem = Interaction & { contacts: Pick<Contact, "id" | "fullName" | "email">[] };

export type AccountDetail = Account & {
  owner: Pick<Teammate, "id" | "name" | "email"> | null;
  locations: AccountLocation[];
  contacts: Contact[];
  keyDates: KeyDate[];
  openTasks: Task[];
  opportunities: Opportunity[];
  latestBrief: ResearchBrief | null;
};

export type DashboardItemRef = {
  accountId: string | null;
  accountName: string | null;
  contactName: string | null;
  contactTitle: string | null;
};

export type Dashboard = {
  keyDates: (KeyDate & DashboardItemRef)[];
  due: (Task & DashboardItemRef & { overdue: boolean })[];
  teamRequests: { teammate: Pick<Teammate, "id" | "name">; tasks: (Task & DashboardItemRef)[] }[];
  suggested: {
    accountId: string;
    accountName: string;
    contactId: string | null;
    contactName: string | null;
    contactTitle: string | null;
    /** Short signal word, e.g. "Driver", "Starred", "Quiet". */
    signal: string;
    reason: string;
    // people stream: next-best-contact scoring (additive).
    score?: number;
    channel?: "email" | "linkedin" | "call";
    angle?: string;
  }[];
  meetings: (Opportunity & DashboardItemRef)[];
  pipeline: Record<Stage, number>;
  // stream: inbound (additive). Threads where our email got no reply within the gap; mail waiting in the Review tray.
  noReply?: {
    threadKey: string;
    interactionId: string;
    accountId: string;
    accountName: string;
    contactId: string;
    contactName: string;
    contactTitle: string | null;
    subject: string | null;
    sentAt: Date | string;
    businessDays: number;
  }[];
  review?: {
    id: string;
    accountId: string | null;
    accountName: string | null;
    subject: string | null;
    occurredAt: Date | string;
    reason: string;
    suspicious: boolean;
    hiddenRemoved: boolean;
    proposals: { field: string; value?: string; reason: string }[];
  }[];
};

export type ImportPreview = {
  kind: "accounts" | "contacts";
  filename: string;
  headers: string[];
  sample: Record<string, string>[];
  totalRows: number;
  /** header -> target field (or "" to ignore / "extra" to keep as free-form). */
  suggestedMapping: Record<string, string>;
  targetFields: { key: string; label: string; required?: boolean }[];
};

export type ImportResult = {
  jobId: string;
  totalRows: number;
  inserted: number;
  updated: number;
  skipped: number;
  errors: { row: number; message: string }[];
  /** Contacts import only: accounts created for companies not yet in GTMx. */
  accountsCreated?: number;
};
