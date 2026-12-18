CREATE TABLE "followup_reminders" (
	"thread_key" text PRIMARY KEY NOT NULL,
	"interaction_id" uuid,
	"snoozed_until" timestamp with time zone,
	"stopped_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "no_reply_days" integer;--> statement-breakpoint
ALTER TABLE "interactions" ADD COLUMN "inbound_security" jsonb;--> statement-breakpoint
ALTER TABLE "interactions" ADD COLUMN "review_reason" text;--> statement-breakpoint
ALTER TABLE "followup_reminders" ADD CONSTRAINT "followup_reminders_interaction_id_interactions_id_fk" FOREIGN KEY ("interaction_id") REFERENCES "public"."interactions"("id") ON DELETE set null ON UPDATE no action;