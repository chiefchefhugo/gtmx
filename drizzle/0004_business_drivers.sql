CREATE TYPE "public"."driver_category" AS ENUM('regulation', 'funding', 'leadership_change', 'expansion', 'tech_change', 'event', 'seasonal', 'other');--> statement-breakpoint
CREATE TYPE "public"."driver_confidence" AS ENUM('confirmed', 'to_confirm');--> statement-breakpoint
CREATE TABLE "drivers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"category" "driver_category" DEFAULT 'other' NOT NULL,
	"category_label" text,
	"description" text,
	"countries" text[] DEFAULT '{}'::text[] NOT NULL,
	"industries" text[] DEFAULT '{}'::text[] NOT NULL,
	"size_bands" text[] DEFAULT '{}'::text[] NOT NULL,
	"date" date,
	"phase" text,
	"source_url" text,
	"last_checked" date,
	"confidence" "driver_confidence" DEFAULT 'confirmed' NOT NULL,
	"preset_key" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "driver_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "triggers" ADD COLUMN "account_id" uuid;--> statement-breakpoint
CREATE INDEX "drivers_date_idx" ON "drivers" USING btree ("date");--> statement-breakpoint
CREATE INDEX "drivers_preset_idx" ON "drivers" USING btree ("preset_key");--> statement-breakpoint
ALTER TABLE "triggers" ADD CONSTRAINT "triggers_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "triggers_account_idx" ON "triggers" USING btree ("account_id");