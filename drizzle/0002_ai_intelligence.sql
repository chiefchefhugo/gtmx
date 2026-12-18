ALTER TABLE "ai_audit_log" ADD COLUMN "input_tokens" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_audit_log" ADD COLUMN "output_tokens" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_audit_log" ADD COLUMN "cache_read_tokens" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_audit_log" ADD COLUMN "cache_write_tokens" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_audit_log" ADD COLUMN "cost_usd" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_audit_log" ADD COLUMN "status" text DEFAULT 'ok' NOT NULL;--> statement-breakpoint
ALTER TABLE "voice_profiles" ADD COLUMN "style_card" text;--> statement-breakpoint
ALTER TABLE "voice_profiles" ADD COLUMN "style_stats" jsonb;--> statement-breakpoint
ALTER TABLE "voice_profiles" ADD COLUMN "style_card_updated_at" timestamp with time zone;