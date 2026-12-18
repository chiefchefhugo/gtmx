/**
 * GTMx data model (phase 0/1). Accounts, contacts and interactions are the heart;
 * everything else hangs off them. See docs/DATA_MODEL.md for the why.
 *
 * Conventions: uuid primary keys, timestamptz everywhere, ISO 3166-1 alpha-2
 * country codes, lower-cased emails and domains.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// ---------- enums ----------
export const accountStatus = pgEnum("account_status", [
  "prospect",
  "engaged",
  "customer",
  "paused",
  "disqualified",
]);
export const locationType = pgEnum("location_type", ["hq", "subsidiary", "branch"]);
export const seniority = pgEnum("seniority", ["c_level", "vp", "director", "head", "manager", "specialist", "other"]);
export const contactStatus = pgEnum("contact_status", ["active", "left", "bounced"]);
export const language = pgEnum("language", ["en", "fi", "sv", "other"]);
export const channel = pgEnum("channel", ["email", "linkedin", "call", "meeting", "note"]);
export const direction = pgEnum("direction", ["outbound", "inbound", "internal"]);
export const keyDateStatus = pgEnum("key_date_status", ["open", "done", "dismissed"]);
/** "mandate" is a legacy value kept for old rows; generic, dated events now live in `drivers`. */
export const triggerType = pgEnum("trigger_type", ["mandate", "news", "job_change", "funding", "other"]);
export const driverCategory = pgEnum("driver_category", [
  "regulation",
  "funding",
  "leadership_change",
  "expansion",
  "tech_change",
  "event",
  "seasonal",
  "other",
]);
export const driverConfidence = pgEnum("driver_confidence", ["confirmed", "to_confirm"]);
export const campaignStatus = pgEnum("campaign_status", ["draft", "active", "paused", "done"]);
export const draftStatus = pgEnum("draft_status", ["draft", "sent", "discarded"]);
export const taskType = pgEnum("task_type", ["follow_up", "call", "research", "request", "other"]);
export const taskStatus = pgEnum("task_status", ["open", "done", "snoozed"]);
export const taskSource = pgEnum("task_source", ["app", "voice", "request_link", "auto"]);
export const stage = pgEnum("opportunity_stage", ["booked", "held", "opportunity", "proposal", "won", "lost"]);
export const importKind = pgEnum("import_kind", ["accounts", "contacts"]);
export const importStatus = pgEnum("import_status", ["previewed", "running", "done", "failed"]);

const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updated = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ---------- team ----------
/** Teammates: account owners and colleagues whose calendars we may check. `isMe` marks the user. */
export const teammates = pgTable(
  "teammates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    role: text("role"),
    isMe: boolean("is_me").notNull().default(false),
    isKeyPerson: boolean("is_key_person").notNull().default(false),
    calendarAccess: boolean("calendar_access").notNull().default(false),
    /** Secret token for the no-login request link. Rotate to revoke. */
    requestLinkToken: text("request_link_token"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex("teammates_email_uq").on(t.email), uniqueIndex("teammates_token_uq").on(t.requestLinkToken)],
);

// ---------- accounts ----------
export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** Normalised name used for fuzzy de-duplication when no domain is known. */
    nameKey: text("name_key").notNull(),
    /** First domain is primary. Used to match email to accounts. */
    domains: text("domains").array().notNull().default(sql`'{}'::text[]`),
    website: text("website"),
    industry: text("industry"),
    description: text("description"),
    employeeCount: integer("employee_count"),
    sizeBand: text("size_band"),
    revenueBand: text("revenue_band"),
    hqCountry: text("hq_country"),
    /** Finnish Business ID (Y-tunnus), verified against YTJ before registry data is attached. */
    businessId: text("business_id"),
    lei: text("lei"),
    /** Parent group LEI from GLEIF level 2; links accounts in the same company group for recall. */
    parentLei: text("parent_lei"),
    starred: boolean("starred").notNull().default(false),
    /** 0..1 driver exposure (legacy column name): subsidiary countries against country-scoped business drivers. */
    mandateScore: real("mandate_score"),
    /** 0..1, industry/size/country match to the seller's best customers. */
    fitScore: real("fit_score"),
    status: accountStatus("status").notNull().default("prospect"),
    ownerId: uuid("owner_id").references(() => teammates.id, { onDelete: "set null" }),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    notes: text("notes"),
    /** Free-form extra columns from imports, kept so nothing the user curated is lost. */
    extra: jsonb("extra").$type<Record<string, string>>().notNull().default({}),
    source: text("source"),
    lastTouchAt: timestamp("last_touch_at", { withTimezone: true }),
    /** stream: inbound. Business days before a sent email without a reply shows as "No reply" (null = global default). */
    noReplyDays: integer("no_reply_days"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    index("accounts_name_key_idx").on(t.nameKey),
    index("accounts_domains_gin").using("gin", t.domains),
    index("accounts_owner_idx").on(t.ownerId),
    index("accounts_status_idx").on(t.status),
    index("accounts_hq_country_idx").on(t.hqCountry),
    index("accounts_last_touch_idx").on(t.lastTouchAt),
    index("accounts_business_id_idx").on(t.businessId),
    index("accounts_parent_lei_idx").on(t.parentLei),
  ],
);

/** Where an account operates. Drives country-scoped business drivers and campaigns. */
export const accountLocations = pgTable(
  "account_locations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    country: text("country").notNull(),
    entityName: text("entity_name"),
    type: locationType("type").notNull().default("subsidiary"),
    source: text("source"),
    createdAt: created(),
  },
  (t) => [
    index("locations_account_idx").on(t.accountId),
    index("locations_country_idx").on(t.country),
    uniqueIndex("locations_account_country_type_uq").on(t.accountId, t.country, t.type),
  ],
);

// ---------- contacts ----------
export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),
    firstName: text("first_name"),
    lastName: text("last_name"),
    fullName: text("full_name").notNull(),
    title: text("title"),
    function: text("function"),
    seniority: seniority("seniority"),
    email: text("email"),
    phone: text("phone"),
    linkedinUrl: text("linkedin_url"),
    startedAt: date("started_at"),
    language: language("language"),
    status: contactStatus("status").notNull().default("active"),
    /** Set on unsubscribe or by hand. Blocks drafts to this person. */
    doNotContact: boolean("do_not_contact").notNull().default(false),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    extra: jsonb("extra").$type<Record<string, string>>().notNull().default({}),
    source: text("source"),
    lastTouchAt: timestamp("last_touch_at", { withTimezone: true }),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex("contacts_email_uq").on(t.email),
    index("contacts_account_idx").on(t.accountId),
    index("contacts_name_idx").on(t.fullName),
  ],
);

// ---------- interactions (account memory) ----------
export const interactions = pgTable(
  "interactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "cascade" }),
    channel: channel("channel").notNull(),
    direction: direction("direction").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    subject: text("subject"),
    body: text("body"),
    summary: text("summary"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    outcome: text("outcome"),
    /** Classifier output (see intelligence spec): category, objection type, confidence, language. */
    category: text("category"),
    objectionType: text("objection_type"),
    confidence: real("confidence"),
    language: language("language"),
    /** Unmatched or low-confidence mail waits in the Review tray until the user links it. */
    needsReview: boolean("needs_review").notNull().default(false),
    inReplyTo: text("in_reply_to"),
    /** Graph internetMessageId or similar; makes mail sync idempotent. */
    sourceMessageId: text("source_message_id"),
    conversationId: text("conversation_id"),
    loggedById: uuid("logged_by_id").references(() => teammates.id, { onDelete: "set null" }),
    // stream: inbound. What the inbound sanitiser stripped and flagged (null = not inbound mail / nothing checked).
    inboundSecurity: jsonb("inbound_security").$type<InboundSecurity>(),
    /** stream: inbound. Why the message waits in the Review tray (shown to the user). */
    reviewReason: text("review_reason"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("interactions_source_msg_uq").on(t.sourceMessageId),
    index("interactions_account_time_idx").on(t.accountId, t.occurredAt),
    index("interactions_conversation_idx").on(t.conversationId),
    index("interactions_review_idx").on(t.needsReview),
  ],
);

export const interactionContacts = pgTable(
  "interaction_contacts",
  {
    interactionId: uuid("interaction_id")
      .notNull()
      .references(() => interactions.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("to"), // from | to | cc | attendee
  },
  (t) => [primaryKey({ columns: [t.interactionId, t.contactId] }), index("ic_contact_idx").on(t.contactId)],
);

/** "Come back to me in January 2027": promised return dates and other key dates. */
export const keyDates = pgTable(
  "key_dates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    date: date("date").notNull(),
    reason: text("reason").notNull(),
    sourceInteractionId: uuid("source_interaction_id").references(() => interactions.id, { onDelete: "set null" }),
    status: keyDateStatus("status").notNull().default("open"),
    createdAt: created(),
  },
  (t) => [index("key_dates_date_idx").on(t.status, t.date), index("key_dates_account_idx").on(t.accountId)],
);

// ---------- fact store ----------
export const factSource = pgEnum("fact_source", [
  "web",
  "registry",
  "email",
  "linkedin_manual",
  "voice",
  "import",
  "user",
]);

/** Every claim a draft may use, with its source and expiry. Drafts may only cite non-expired facts. */
export const accountFacts = pgTable(
  "account_facts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    claim: text("claim").notNull(),
    category: text("category"), // e.g. registry, news, job_ad, mandate, erp, pain
    source: factSource("source").notNull(),
    sourceUrl: text("source_url"),
    sourceInteractionId: uuid("source_interaction_id").references(() => interactions.id, { onDelete: "set null" }),
    confidence: real("confidence"),
    foundAt: timestamp("found_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [index("facts_account_idx").on(t.accountId, t.expiresAt)],
);

/** Append-only running record per account. Never rewritten, so recall stays auditable. */
export const accountMemory = pgTable(
  "account_memory",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    entry: text("entry").notNull(),
    sourceInteractionId: uuid("source_interaction_id").references(() => interactions.id, { onDelete: "set null" }),
    createdAt: created(),
  },
  (t) => [index("memory_account_idx").on(t.accountId, t.createdAt)],
);

/** What a sent email used, so later drafts can avoid repeating it. */
export const messageFingerprints = pgTable(
  "message_fingerprints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    interactionId: uuid("interaction_id")
      .notNull()
      .references(() => interactions.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "cascade" }),
    openerType: text("opener_type"),
    angle: text("angle"),
    proofPoint: text("proof_point"),
    callToAction: text("call_to_action"),
    phrases: text("phrases").array().notNull().default(sql`'{}'::text[]`),
    createdAt: created(),
  },
  (t) => [uniqueIndex("fingerprints_interaction_uq").on(t.interactionId), index("fingerprints_account_idx").on(t.accountId)],
);

// ---------- research, products, triggers, campaigns ----------
export type Citation = { title: string; url: string; quote?: string };

export const researchBriefs = pgTable(
  "research_briefs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    pitchAngle: text("pitch_angle"),
    citations: jsonb("citations").$type<Citation[]>().notNull().default([]),
    model: text("model"),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow(),
    staleAfter: timestamp("stale_after", { withTimezone: true }),
  },
  (t) => [index("briefs_account_idx").on(t.accountId, t.generatedAt)],
);

export type ObjectionAnswer = { objection: string; answer: string };

export const products = pgTable("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  oneLiner: text("one_liner").notNull(),
  whoItFits: text("who_it_fits"),
  triggers: text("triggers").array().notNull().default(sql`'{}'::text[]`),
  proofPoints: text("proof_points").array().notNull().default(sql`'{}'::text[]`),
  objections: jsonb("objections").$type<ObjectionAnswer[]>().notNull().default([]),
  countries: text("countries").array().notNull().default(sql`'{}'::text[]`),
  pricingNotes: text("pricing_notes"),
  // --- stream: library ---
  /** Who it is for: industries (free words), size bands as in accounts.size_band, pains it removes, links. */
  industries: text("industries").array().notNull().default(sql`'{}'::text[]`),
  sizeBands: text("size_bands").array().notNull().default(sql`'{}'::text[]`),
  pains: text("pains").array().notNull().default(sql`'{}'::text[]`),
  links: text("links").array().notNull().default(sql`'{}'::text[]`),
  /** Seeded placeholder, marked "Example — replace with yours". */
  isExample: boolean("is_example").notNull().default(false),
  /** Business drivers this product answers (drivers.id). A matching driver raises the fit. */
  driverIds: uuid("driver_ids").array().notNull().default(sql`'{}'::uuid[]`),
  // --- end stream: library ---
  createdAt: created(),
  updatedAt: updated(),
});

/**
 * Account-specific (or country-wide) events: news, a job change, a funding round.
 * Generic events that apply to many accounts live in `drivers`.
 */
export const triggers = pgTable(
  "triggers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: triggerType("type").notNull(),
    /** The account it concerns; null for a country-wide event (matched through account_locations). */
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "cascade" }),
    country: text("country"),
    date: date("date"),
    title: text("title").notNull(),
    description: text("description"),
    sourceUrl: text("source_url"),
    createdAt: created(),
  },
  (t) => [index("triggers_country_date_idx").on(t.country, t.date), index("triggers_account_idx").on(t.accountId)],
);

/**
 * Business drivers: dated or ongoing events that make an account more likely to buy
 * (a regulation deadline, a funding wave, a trade fair, budget season). Scope says which
 * accounts they apply to; an empty list means any. Presets (e.g. EU e-invoicing mandates)
 * install rows with `preset_key` set so they can be removed together.
 */
export const drivers = pgTable(
  "drivers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    category: driverCategory("category").notNull().default("other"),
    /** Free-text label that replaces the category name in the UI, e.g. "Trade fair". */
    categoryLabel: text("category_label"),
    description: text("description"),
    countries: text("countries").array().notNull().default(sql`'{}'::text[]`),
    industries: text("industries").array().notNull().default(sql`'{}'::text[]`),
    sizeBands: text("size_bands").array().notNull().default(sql`'{}'::text[]`),
    /** Null for an ongoing driver. */
    date: date("date"),
    /** Phase or notes, e.g. "Issue: turnover above EUR 800,000". */
    phase: text("phase"),
    sourceUrl: text("source_url"),
    lastChecked: date("last_checked"),
    confidence: driverConfidence("confidence").notNull().default("confirmed"),
    presetKey: text("preset_key"),
    active: boolean("active").notNull().default(true),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("drivers_date_idx").on(t.date), index("drivers_preset_idx").on(t.presetKey)],
);

export type AudienceFilter = {
  countries?: string[];
  industries?: string[];
  sizeBands?: string[];
  ownerIds?: string[];
  tags?: string[];
  // --- stream: campaigns ---
  statuses?: ("prospect" | "engaged" | "customer" | "paused" | "disqualified")[];
  starred?: boolean;
  // --- end stream: campaigns ---
};

export const campaigns = pgTable("campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  triggerId: uuid("trigger_id").references(() => triggers.id, { onDelete: "set null" }),
  productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
  angle: text("angle"),
  audience: jsonb("audience").$type<AudienceFilter>().notNull().default({}),
  followUpDays: integer("follow_up_days"),
  status: campaignStatus("status").notNull().default("draft"),
  // --- stream: campaigns --- the business driver the campaign answers (null = custom audience) and a campaign-wide steer.
  driverId: uuid("driver_id").references(() => drivers.id, { onDelete: "set null" }),
  steer: text("steer"),
  // --- end stream: campaigns ---
  createdAt: created(),
  updatedAt: updated(),
});

// ---------- drafting ----------
export type DraftSource = { kind: "account" | "interaction" | "research" | "product" | "trigger"; id: string; label: string };

export const drafts = pgTable(
  "drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    channel: channel("channel").notNull().default("email"),
    language: language("language").notNull().default("en"),
    angle: text("angle"),
    subject: text("subject"),
    text: text("text").notNull(),
    sources: jsonb("sources").$type<DraftSource[]>().notNull().default([]),
    similarityScore: real("similarity_score"),
    status: draftStatus("status").notNull().default("draft"),
    /** The text the user actually sent, when different. Feeds the voice profile. */
    finalText: text("final_text"),
    sentInteractionId: uuid("sent_interaction_id").references(() => interactions.id, { onDelete: "set null" }),
    model: text("model"),
    // drafts stream: latest quality gate result, and when the user approved it as ready to send.
    quality: jsonb("quality").$type<DraftQuality>(),
    readyAt: timestamp("ready_at", { withTimezone: true }),
    /** mcp stream: where the draft came from: "app" (GTMx's drafter or a hand-written letter) or "connector" (the user's own Claude). */
    source: text("source").notNull().default("app"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("drafts_account_idx").on(t.accountId, t.createdAt), index("drafts_status_idx").on(t.status, t.updatedAt)],
);

// ---------- tasks and pipeline ----------
export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: taskType("type").notNull(),
    title: text("title").notNull(),
    context: text("context"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    fromTeammateId: uuid("from_teammate_id").references(() => teammates.id, { onDelete: "set null" }),
    linkedInteractionId: uuid("linked_interaction_id").references(() => interactions.id, { onDelete: "set null" }),
    status: taskStatus("status").notNull().default("open"),
    snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
    source: taskSource("source").notNull().default("app"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    index("tasks_status_due_idx").on(t.status, t.dueAt),
    index("tasks_from_idx").on(t.fromTeammateId),
    index("tasks_account_idx").on(t.accountId),
  ],
);

export const opportunities = pgTable(
  "opportunities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    ownerId: uuid("owner_id").references(() => teammates.id, { onDelete: "set null" }),
    stage: stage("stage").notNull().default("booked"),
    meetingAt: timestamp("meeting_at", { withTimezone: true }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    sizeEstimate: numeric("size_estimate", { precision: 14, scale: 2 }),
    currency: text("currency").default("EUR"),
    nextStep: text("next_step"),
    closedReason: text("closed_reason"),
    /** Calendar event id when created from a detected meeting invite. */
    sourceEventId: text("source_event_id"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    index("opps_stage_idx").on(t.stage),
    index("opps_account_idx").on(t.accountId),
    uniqueIndex("opps_source_event_uq").on(t.sourceEventId),
  ],
);

// ---------- user settings and voice ----------
export type VoiceRule = { rule: string; example?: string };
export type ObjectionStyle = { objection: string; howIAnswer: string; example?: string };

/** Single row for the personal-tool phase. Readable and editable by the user. */
export const voiceProfiles = pgTable("voice_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  teammateId: uuid("teammate_id")
    .notNull()
    .references(() => teammates.id, { onDelete: "cascade" }),
  defaultLanguage: language("default_language").notNull().default("en"),
  defaultFollowUpDays: integer("default_follow_up_days").notNull().default(5),
  timezone: text("timezone").notNull().default("Europe/London"),
  rules: jsonb("rules").$type<VoiceRule[]>().notNull().default([]),
  examples: jsonb("examples").$type<string[]>().notNull().default([]),
  bannedPhrases: text("banned_phrases").array().notNull().default(sql`'{}'::text[]`),
  objectionStyles: jsonb("objection_styles").$type<ObjectionStyle[]>().notNull().default([]),
  // --- stream: ai (intelligence) ---
  /** Learned style card (plain text) built from sent mail by src/server/intelligence/style.ts. Read by the drafter. */
  styleCard: text("style_card"),
  /** Deterministic stats behind the style card (lengths, greetings, sign-offs, formality, overused phrases). */
  styleStats: jsonb("style_stats").$type<Record<string, unknown>>(),
  styleCardUpdatedAt: timestamp("style_card_updated_at", { withTimezone: true }),
  // --- end stream: ai ---
  updatedAt: updated(),
});

// ---------- imports and audit ----------
export type ImportError = { row: number; message: string };

export const importJobs = pgTable("import_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: importKind("kind").notNull(),
  filename: text("filename").notNull(),
  status: importStatus("status").notNull().default("previewed"),
  mapping: jsonb("mapping").$type<Record<string, string>>().notNull().default({}),
  totalRows: integer("total_rows").notNull().default(0),
  inserted: integer("inserted").notNull().default(0),
  updated: integer("updated").notNull().default(0),
  skipped: integer("skipped").notNull().default(0),
  errors: jsonb("errors").$type<ImportError[]>().notNull().default([]),
  createdAt: created(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

/** Hard rule: log every call that sends data to a model provider. Content is not stored, only its size and hash. */
export const aiAuditLog = pgTable(
  "ai_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    purpose: text("purpose").notNull(),
    model: text("model").notNull(),
    accountId: uuid("account_id").references(() => accounts.id, { onDelete: "set null" }),
    inputSha256: text("input_sha256").notNull(),
    inputChars: integer("input_chars").notNull(),
    outputChars: integer("output_chars").notNull().default(0),
    stub: boolean("stub").notNull().default(false),
    // --- stream: ai (intelligence) --- token usage and cost estimate; never content.
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    costUsd: real("cost_usd").notNull().default(0),
    /** ok | error | refused_budget | fallback_stub */
    status: text("status").notNull().default("ok"),
    // --- end stream: ai ---
  },
  (t) => [index("ai_audit_at_idx").on(t.at)],
);

/** Small key-value store for integration cursors (Graph delta links, subscription ids). */
export const syncState = pgTable("sync_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: updated(),
});


// ---------- drafts stream: draft versions and quality ----------
/** Result of the drafting quality gate (src/server/drafting/gate.ts). */
export type DraftQuality = {
  unique: boolean;
  /** Highest shingle Jaccard similarity of the opening against recent sent openings, 0..1. */
  similarity: number;
  grounded: boolean;
  clean: boolean;
  cliches: string[];
  words: number;
  /** True when the gate asked the model for a second attempt. */
  retried: boolean;
  /** Plain-English reasons for anything that failed. */
  reasons: string[];
};

/** Every generated (or hand-edited, before a regenerate) version of a draft. Regenerate never loses text. */
export const draftVersions = pgTable(
  "draft_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    draftId: uuid("draft_id")
      .notNull()
      .references(() => drafts.id, { onDelete: "cascade" }),
    n: integer("n").notNull(),
    kind: text("kind").notNull().default("generated"), // generated | edited
    channel: channel("channel").notNull().default("email"),
    language: language("language").notNull().default("en"),
    angle: text("angle"),
    steer: text("steer"),
    subject: text("subject"),
    text: text("text").notNull(),
    sources: jsonb("sources").$type<DraftSource[]>().notNull().default([]),
    quality: jsonb("quality").$type<DraftQuality>(),
    noteForSeller: text("note_for_seller"),
    model: text("model"),
    createdAt: created(),
  },
  (t) => [uniqueIndex("draft_versions_draft_n_uq").on(t.draftId, t.n)],
);

// ---------- m365 stream: access gate, encrypted Microsoft tokens, settings ----------
/** The single owner's sign-in credentials. One row, id "owner". */
export const authOwner = pgTable("auth_owner", {
  id: text("id").primaryKey(),
  /** scrypt$N$r$p$salt$hash. Null until the passphrase is set on first run. */
  passphraseHash: text("passphrase_hash"),
  /** Microsoft Graph user id bound when the owner connects Microsoft 365; enables "Sign in with Microsoft". */
  microsoftUserId: text("microsoft_user_id"),
  createdAt: created(),
  updatedAt: updated(),
});

/** Server-side sessions. The cookie holds a random id; only its SHA-256 is stored. Deleting rows signs devices out. */
export const authSessions = pgTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    method: text("method").notNull(), // passphrase | microsoft | setup
    userAgent: text("user_agent"),
    createdAt: created(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("auth_sessions_expires_idx").on(t.expiresAt)],
);

/** OAuth tokens, AES-256-GCM encrypted at rest (see src/server/security/crypto.ts). */
export const oauthTokens = pgTable("oauth_tokens", {
  provider: text("provider").primaryKey(), // "microsoft"
  accountId: text("account_id"),
  accountEmail: text("account_email"),
  accountName: text("account_name"),
  accessTokenEnc: text("access_token_enc").notNull(),
  refreshTokenEnc: text("refresh_token_enc"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  scopes: text("scopes"),
  createdAt: created(),
  updatedAt: updated(),
});

/** Small key-value store for user settings (profile, preferences). */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: updated(),
});

// ---------- calls stream ----------
/** Every stage an opportunity has been in. One row per change; the first row has from_stage null. */
export const opportunityStageHistory = pgTable(
  "opportunity_stage_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    fromStage: stage("from_stage"),
    toStage: stage("to_stage").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    reason: text("reason"),
  },
  (t) => [index("stage_history_opp_idx").on(t.opportunityId, t.at)],
);
// --- stream: library ---
/** Audit of per-person GDPR actions. Holds a hash of the contact id, never the person's data. */
export const privacyLog = pgTable("privacy_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  /** export | erase */
  action: text("action").notNull(),
  subjectSha256: text("subject_sha256").notNull(),
  details: jsonb("details").$type<Record<string, number>>().notNull().default({}),
});
// --- end stream: library ---

// --- stream: inbound ---
/** A change an inbound email asked for (or implied) that waits for the user in the Review tray. */
export type InboundProposal = {
  field: "memory" | "key_date" | "follow_up" | "do_not_contact" | "contact_email" | "contact_phone" | "payment" | "owner" | "stage";
  /** Proposed value, when the email states one (e.g. a new address). Never applied without confirmation. */
  value?: string;
  reason: string;
  status?: "pending" | "accepted" | "rejected";
};

/** Recorded on inbound interactions by src/server/security/inbound.ts. */
export type InboundSecurity = {
  /** Total characters removed as hidden or invisible. */
  removedChars: number;
  /** Per-kind counts: comments, scripts, hidden elements, zero-width, bidi, encoded blocks. */
  counts: Record<string, number>;
  /** Short machine flags: html_comment, hidden_style, white_on_white, zero_width, bidi_control, encoded_block, ... */
  flags: string[];
  /** Prompt-injection or payment-change wording found in the visible or hidden text. */
  suspicious: boolean;
  reasons: string[];
  /** First characters of the hidden text, for the Review tray (never sent to a model). */
  removedSample?: string;
  proposals?: InboundProposal[];
};

/** "No reply" reminder state per thread: snoozed until a moment, or stopped for good. */
export const followupReminders = pgTable("followup_reminders", {
  /** conversationId, or "c:<contactId>" when the thread has no id. */
  threadKey: text("thread_key").primaryKey(),
  interactionId: uuid("interaction_id").references(() => interactions.id, { onDelete: "set null" }),
  snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
  stoppedAt: timestamp("stopped_at", { withTimezone: true }),
  updatedAt: updated(),
});
// --- end stream: inbound ---
// ---------- outlook stream: add-in pairing and tokens ----------
/** Short-lived one-time codes the owner generates in Settings to pair the Outlook pane. Only the hash is stored. */
export const addinPairings = pgTable("addin_pairings", {
  id: uuid("id").primaryKey().defaultRandom(),
  codeHash: text("code_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: created(),
});

/** Long-lived, revocable, read-only bearer tokens for the Outlook pane (scope "addin:read"). Only the SHA-256 is stored. */
export const addinTokens = pgTable(
  "addin_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    scope: text("scope").notNull().default("addin:read"),
    label: text("label").notNull(),
    createdAt: created(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
);
// ---------- end outlook stream ----------

// ---------- mcp stream: Claude connector (remote MCP server + OAuth 2.1 authorization server) ----------
/** OAuth clients that may ask for access: registered dynamically (DCR) or identified by a Client ID Metadata Document URL (CIMD, cached). */
export const mcpClients = pgTable("mcp_clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** The OAuth client_id: a random id for DCR, the metadata document URL for CIMD. */
  clientId: text("client_id").notNull().unique(),
  kind: text("kind").notNull(), // dcr | cimd
  clientName: text("client_name").notNull(),
  redirectUris: text("redirect_uris").array().notNull().default(sql`'{}'::text[]`),
  createdAt: created(),
  /** CIMD: when the metadata document was last fetched (refreshed after a day). */
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
});

/** One connection the owner approved on the consent screen ("Connected clients" in Settings). Revoking it kills every token. */
export const mcpGrants = pgTable("mcp_grants", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: text("client_id").notNull(),
  clientName: text("client_name").notNull(),
  /** Host of the redirect URI the owner approved (shown in Settings). */
  redirectHost: text("redirect_host").notNull(),
  scope: text("scope").notNull(),
  resource: text("resource").notNull(),
  createdAt: created(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/** Single-use authorization codes (10 minutes). Only the SHA-256 is stored; PKCE S256 challenge kept for the token exchange. */
export const mcpAuthCodes = pgTable("mcp_auth_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  codeHash: text("code_hash").notNull().unique(),
  grantId: uuid("grant_id")
    .notNull()
    .references(() => mcpGrants.id, { onDelete: "cascade" }),
  clientId: text("client_id").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: created(),
});

/** Access (1 hour) and refresh (30 days, rotated on every use) tokens. Only SHA-256 hashes are stored. */
export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    grantId: uuid("grant_id")
      .notNull()
      .references(() => mcpGrants.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // access | refresh
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Refresh tokens: set when rotated (a second use means theft or a race). */
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: created(),
  },
  (t) => [index("mcp_tokens_grant_idx").on(t.grantId)],
);

/** Connector audit trail: who did what, when. Tool names, ids and outcomes only, never message content. */
export const mcpAudit = pgTable(
  "mcp_audit",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    grantId: uuid("grant_id").references(() => mcpGrants.id, { onDelete: "set null" }),
    clientName: text("client_name"),
    /** register | authorize | deny | token | refresh | revoke | tool:<name> | refresh_reuse | disabled */
    event: text("event").notNull(),
    status: text("status").notNull(), // ok | denied | error
    /** Ids or a short reason, never content. */
    detail: text("detail"),
  },
  (t) => [index("mcp_audit_at_idx").on(t.at)],
);
// ---------- end mcp stream ----------

// ---------- campaigns stream: the run sheet ----------
export const campaignItemState = pgEnum("campaign_item_state", ["queued", "drafted", "sent", "skipped"]);
/** Variety guard result for a campaign draft (opening and proof point against the rest of the campaign). */
export type CampaignVariety = { ok: boolean; openingSimilarity: number; clashPosition: number | null; proofRepeat: boolean; reasons: string[]; rewrites: number };

/**
 * One account in a campaign, with the person the score picked. Drafts are written lazily,
 * one at a time when the row is opened (never in bulk ahead). Excluded rows stay so the
 * ledger can explain why, and can be included by hand when the rule allows it.
 */
export const campaignItems = pgTable(
  "campaign_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    position: integer("position").notNull(),
    country: text("country"),
    whyNow: text("why_now").notNull().default(""),
    /** Why this person at the account: "Finance · C-level". */
    contactReason: text("contact_reason"),
    score: real("score"),
    /** Exclusion code (min_gap, recent, no_reply, unsubscribed, ...), null when nothing excludes the row. */
    exclusion: text("exclusion"),
    exclusionNote: text("exclusion_note"),
    included: boolean("included").notNull().default(true),
    state: campaignItemState("state").notNull().default("queued"),
    draftId: uuid("draft_id").references(() => drafts.id, { onDelete: "set null" }),
    variety: jsonb("variety").$type<CampaignVariety>(),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex("campaign_items_account_uq").on(t.campaignId, t.accountId),
    index("campaign_items_queue_idx").on(t.campaignId, t.included, t.position),
  ],
);
// ---------- end campaigns stream ----------
