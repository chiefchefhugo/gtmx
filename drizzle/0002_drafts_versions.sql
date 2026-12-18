CREATE TABLE "draft_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"draft_id" uuid NOT NULL,
	"n" integer NOT NULL,
	"kind" text DEFAULT 'generated' NOT NULL,
	"channel" "channel" DEFAULT 'email' NOT NULL,
	"language" "language" DEFAULT 'en' NOT NULL,
	"angle" text,
	"steer" text,
	"subject" text,
	"text" text NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"quality" jsonb,
	"note_for_seller" text,
	"model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "quality" jsonb;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "ready_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "draft_versions" ADD CONSTRAINT "draft_versions_draft_id_drafts_id_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."drafts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "draft_versions_draft_n_uq" ON "draft_versions" USING btree ("draft_id","n");--> statement-breakpoint
CREATE INDEX "drafts_status_idx" ON "drafts" USING btree ("status","updated_at");