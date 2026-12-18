CREATE TYPE "public"."account_status" AS ENUM('prospect', 'engaged', 'customer', 'paused', 'disqualified');--> statement-breakpoint
CREATE TYPE "public"."campaign_status" AS ENUM('draft', 'active', 'paused', 'done');--> statement-breakpoint
CREATE TYPE "public"."channel" AS ENUM('email', 'linkedin', 'call', 'meeting', 'note');--> statement-breakpoint
CREATE TYPE "public"."contact_status" AS ENUM('active', 'left', 'bounced');--> statement-breakpoint
CREATE TYPE "public"."direction" AS ENUM('outbound', 'inbound', 'internal');--> statement-breakpoint
CREATE TYPE "public"."draft_status" AS ENUM('draft', 'sent', 'discarded');--> statement-breakpoint
CREATE TYPE "public"."fact_source" AS ENUM('web', 'registry', 'email', 'linkedin_manual', 'voice', 'import', 'user');--> statement-breakpoint
CREATE TYPE "public"."import_kind" AS ENUM('accounts', 'contacts');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('previewed', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."key_date_status" AS ENUM('open', 'done', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."language" AS ENUM('en', 'fi', 'sv', 'other');--> statement-breakpoint
CREATE TYPE "public"."location_type" AS ENUM('hq', 'subsidiary', 'branch');--> statement-breakpoint
CREATE TYPE "public"."seniority" AS ENUM('c_level', 'vp', 'director', 'head', 'manager', 'specialist', 'other');--> statement-breakpoint
CREATE TYPE "public"."opportunity_stage" AS ENUM('booked', 'held', 'opportunity', 'proposal', 'won', 'lost');--> statement-breakpoint
CREATE TYPE "public"."task_source" AS ENUM('app', 'voice', 'request_link', 'auto');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('open', 'done', 'snoozed');--> statement-breakpoint
CREATE TYPE "public"."task_type" AS ENUM('follow_up', 'call', 'research', 'request', 'other');--> statement-breakpoint
CREATE TYPE "public"."trigger_type" AS ENUM('mandate', 'news', 'job_change', 'funding', 'other');--> statement-breakpoint
CREATE TABLE "account_facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"contact_id" uuid,
	"claim" text NOT NULL,
	"category" text,
	"source" "fact_source" NOT NULL,
	"source_url" text,
	"source_interaction_id" uuid,
	"confidence" real,
	"found_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "account_locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"country" text NOT NULL,
	"entity_name" text,
	"type" "location_type" DEFAULT 'subsidiary' NOT NULL,
	"source" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account_memory" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"entry" text NOT NULL,
	"source_interaction_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"domains" text[] DEFAULT '{}'::text[] NOT NULL,
	"website" text,
	"industry" text,
	"description" text,
	"employee_count" integer,
	"size_band" text,
	"revenue_band" text,
	"hq_country" text,
	"business_id" text,
	"lei" text,
	"parent_lei" text,
	"starred" boolean DEFAULT false NOT NULL,
	"mandate_score" real,
	"fit_score" real,
	"status" "account_status" DEFAULT 'prospect' NOT NULL,
	"owner_id" uuid,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"notes" text,
	"extra" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" text,
	"last_touch_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"purpose" text NOT NULL,
	"model" text NOT NULL,
	"account_id" uuid,
	"input_sha256" text NOT NULL,
	"input_chars" integer NOT NULL,
	"output_chars" integer DEFAULT 0 NOT NULL,
	"stub" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"trigger_id" uuid,
	"product_id" uuid,
	"angle" text,
	"audience" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"follow_up_days" integer,
	"status" "campaign_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid,
	"first_name" text,
	"last_name" text,
	"full_name" text NOT NULL,
	"title" text,
	"function" text,
	"seniority" "seniority",
	"email" text,
	"phone" text,
	"linkedin_url" text,
	"started_at" date,
	"language" "language",
	"status" "contact_status" DEFAULT 'active' NOT NULL,
	"do_not_contact" boolean DEFAULT false NOT NULL,
	"last_verified_at" timestamp with time zone,
	"extra" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" text,
	"last_touch_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid,
	"contact_id" uuid,
	"campaign_id" uuid,
	"channel" "channel" DEFAULT 'email' NOT NULL,
	"language" "language" DEFAULT 'en' NOT NULL,
	"angle" text,
	"subject" text,
	"text" text NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"similarity_score" real,
	"status" "draft_status" DEFAULT 'draft' NOT NULL,
	"final_text" text,
	"sent_interaction_id" uuid,
	"model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "import_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "import_kind" NOT NULL,
	"filename" text NOT NULL,
	"status" "import_status" DEFAULT 'previewed' NOT NULL,
	"mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"total_rows" integer DEFAULT 0 NOT NULL,
	"inserted" integer DEFAULT 0 NOT NULL,
	"updated" integer DEFAULT 0 NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "interaction_contacts" (
	"interaction_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"role" text DEFAULT 'to' NOT NULL,
	CONSTRAINT "interaction_contacts_interaction_id_contact_id_pk" PRIMARY KEY("interaction_id","contact_id")
);
--> statement-breakpoint
CREATE TABLE "interactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid,
	"channel" "channel" NOT NULL,
	"direction" "direction" NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"subject" text,
	"body" text,
	"summary" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"outcome" text,
	"category" text,
	"objection_type" text,
	"confidence" real,
	"language" "language",
	"needs_review" boolean DEFAULT false NOT NULL,
	"in_reply_to" text,
	"source_message_id" text,
	"conversation_id" text,
	"logged_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "key_dates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"contact_id" uuid,
	"date" date NOT NULL,
	"reason" text NOT NULL,
	"source_interaction_id" uuid,
	"status" "key_date_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "message_fingerprints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"interaction_id" uuid NOT NULL,
	"account_id" uuid,
	"opener_type" text,
	"angle" text,
	"proof_point" text,
	"call_to_action" text,
	"phrases" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opportunities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"contact_id" uuid,
	"owner_id" uuid,
	"stage" "opportunity_stage" DEFAULT 'booked' NOT NULL,
	"meeting_at" timestamp with time zone,
	"product_id" uuid,
	"size_estimate" numeric(14, 2),
	"currency" text DEFAULT 'EUR',
	"next_step" text,
	"closed_reason" text,
	"source_event_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"one_liner" text NOT NULL,
	"who_it_fits" text,
	"triggers" text[] DEFAULT '{}'::text[] NOT NULL,
	"proof_points" text[] DEFAULT '{}'::text[] NOT NULL,
	"objections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"countries" text[] DEFAULT '{}'::text[] NOT NULL,
	"pricing_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_briefs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"text" text NOT NULL,
	"pitch_angle" text,
	"citations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"model" text,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stale_after" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "task_type" NOT NULL,
	"title" text NOT NULL,
	"context" text,
	"due_at" timestamp with time zone,
	"account_id" uuid,
	"contact_id" uuid,
	"from_teammate_id" uuid,
	"linked_interaction_id" uuid,
	"status" "task_status" DEFAULT 'open' NOT NULL,
	"snoozed_until" timestamp with time zone,
	"source" "task_source" DEFAULT 'app' NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teammates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"role" text,
	"is_me" boolean DEFAULT false NOT NULL,
	"is_key_person" boolean DEFAULT false NOT NULL,
	"calendar_access" boolean DEFAULT false NOT NULL,
	"request_link_token" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "triggers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "trigger_type" NOT NULL,
	"country" text,
	"date" date,
	"title" text NOT NULL,
	"description" text,
	"source_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "voice_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teammate_id" uuid NOT NULL,
	"default_language" "language" DEFAULT 'en' NOT NULL,
	"default_follow_up_days" integer DEFAULT 5 NOT NULL,
	"timezone" text DEFAULT 'Europe/London' NOT NULL,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"examples" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"banned_phrases" text[] DEFAULT '{}'::text[] NOT NULL,
	"objection_styles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account_facts" ADD CONSTRAINT "account_facts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_facts" ADD CONSTRAINT "account_facts_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_facts" ADD CONSTRAINT "account_facts_source_interaction_id_interactions_id_fk" FOREIGN KEY ("source_interaction_id") REFERENCES "public"."interactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_locations" ADD CONSTRAINT "account_locations_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_memory" ADD CONSTRAINT "account_memory_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_memory" ADD CONSTRAINT "account_memory_source_interaction_id_interactions_id_fk" FOREIGN KEY ("source_interaction_id") REFERENCES "public"."interactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_owner_id_teammates_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."teammates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_audit_log" ADD CONSTRAINT "ai_audit_log_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_trigger_id_triggers_id_fk" FOREIGN KEY ("trigger_id") REFERENCES "public"."triggers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_sent_interaction_id_interactions_id_fk" FOREIGN KEY ("sent_interaction_id") REFERENCES "public"."interactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interaction_contacts" ADD CONSTRAINT "interaction_contacts_interaction_id_interactions_id_fk" FOREIGN KEY ("interaction_id") REFERENCES "public"."interactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interaction_contacts" ADD CONSTRAINT "interaction_contacts_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interactions" ADD CONSTRAINT "interactions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interactions" ADD CONSTRAINT "interactions_logged_by_id_teammates_id_fk" FOREIGN KEY ("logged_by_id") REFERENCES "public"."teammates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_dates" ADD CONSTRAINT "key_dates_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_dates" ADD CONSTRAINT "key_dates_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_dates" ADD CONSTRAINT "key_dates_source_interaction_id_interactions_id_fk" FOREIGN KEY ("source_interaction_id") REFERENCES "public"."interactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_fingerprints" ADD CONSTRAINT "message_fingerprints_interaction_id_interactions_id_fk" FOREIGN KEY ("interaction_id") REFERENCES "public"."interactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_fingerprints" ADD CONSTRAINT "message_fingerprints_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_owner_id_teammates_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."teammates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_briefs" ADD CONSTRAINT "research_briefs_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_from_teammate_id_teammates_id_fk" FOREIGN KEY ("from_teammate_id") REFERENCES "public"."teammates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_linked_interaction_id_interactions_id_fk" FOREIGN KEY ("linked_interaction_id") REFERENCES "public"."interactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_profiles" ADD CONSTRAINT "voice_profiles_teammate_id_teammates_id_fk" FOREIGN KEY ("teammate_id") REFERENCES "public"."teammates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "facts_account_idx" ON "account_facts" USING btree ("account_id","expires_at");--> statement-breakpoint
CREATE INDEX "locations_account_idx" ON "account_locations" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "locations_country_idx" ON "account_locations" USING btree ("country");--> statement-breakpoint
CREATE UNIQUE INDEX "locations_account_country_type_uq" ON "account_locations" USING btree ("account_id","country","type");--> statement-breakpoint
CREATE INDEX "memory_account_idx" ON "account_memory" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "accounts_name_key_idx" ON "accounts" USING btree ("name_key");--> statement-breakpoint
CREATE INDEX "accounts_domains_gin" ON "accounts" USING gin ("domains");--> statement-breakpoint
CREATE INDEX "accounts_owner_idx" ON "accounts" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "accounts_status_idx" ON "accounts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "accounts_hq_country_idx" ON "accounts" USING btree ("hq_country");--> statement-breakpoint
CREATE INDEX "accounts_last_touch_idx" ON "accounts" USING btree ("last_touch_at");--> statement-breakpoint
CREATE INDEX "accounts_business_id_idx" ON "accounts" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "accounts_parent_lei_idx" ON "accounts" USING btree ("parent_lei");--> statement-breakpoint
CREATE INDEX "ai_audit_at_idx" ON "ai_audit_log" USING btree ("at");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_email_uq" ON "contacts" USING btree ("email");--> statement-breakpoint
CREATE INDEX "contacts_account_idx" ON "contacts" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "contacts_name_idx" ON "contacts" USING btree ("full_name");--> statement-breakpoint
CREATE INDEX "drafts_account_idx" ON "drafts" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "ic_contact_idx" ON "interaction_contacts" USING btree ("contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "interactions_source_msg_uq" ON "interactions" USING btree ("source_message_id");--> statement-breakpoint
CREATE INDEX "interactions_account_time_idx" ON "interactions" USING btree ("account_id","occurred_at");--> statement-breakpoint
CREATE INDEX "interactions_conversation_idx" ON "interactions" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "interactions_review_idx" ON "interactions" USING btree ("needs_review");--> statement-breakpoint
CREATE INDEX "key_dates_date_idx" ON "key_dates" USING btree ("status","date");--> statement-breakpoint
CREATE INDEX "key_dates_account_idx" ON "key_dates" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fingerprints_interaction_uq" ON "message_fingerprints" USING btree ("interaction_id");--> statement-breakpoint
CREATE INDEX "fingerprints_account_idx" ON "message_fingerprints" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "opps_stage_idx" ON "opportunities" USING btree ("stage");--> statement-breakpoint
CREATE INDEX "opps_account_idx" ON "opportunities" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opps_source_event_uq" ON "opportunities" USING btree ("source_event_id");--> statement-breakpoint
CREATE INDEX "briefs_account_idx" ON "research_briefs" USING btree ("account_id","generated_at");--> statement-breakpoint
CREATE INDEX "tasks_status_due_idx" ON "tasks" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "tasks_from_idx" ON "tasks" USING btree ("from_teammate_id");--> statement-breakpoint
CREATE INDEX "tasks_account_idx" ON "tasks" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "teammates_email_uq" ON "teammates" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "teammates_token_uq" ON "teammates" USING btree ("request_link_token");--> statement-breakpoint
CREATE INDEX "triggers_country_date_idx" ON "triggers" USING btree ("country","date");