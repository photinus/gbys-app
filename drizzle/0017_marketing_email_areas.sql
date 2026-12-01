CREATE TYPE "public"."marketing_campaign_status" AS ENUM('draft', 'queued', 'sending', 'sent', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."marketing_send_status" AS ENUM('pending', 'sending', 'sent', 'failed', 'skipped');--> statement-breakpoint
CREATE TABLE "email_preference_areas" (
	"user_id" text NOT NULL,
	"service_area_id" uuid NOT NULL,
	CONSTRAINT "email_preference_areas_user_id_service_area_id_pk" PRIMARY KEY("user_id","service_area_id")
);
--> statement-breakpoint
CREATE TABLE "email_preferences" (
	"user_id" text PRIMARY KEY NOT NULL,
	"marketing_opt_in" boolean DEFAULT false NOT NULL,
	"consented_at" timestamp with time zone,
	"consent_source" text,
	"consent_ip" text,
	"consent_user_agent" text,
	"unsubscribed_at" timestamp with time zone,
	"unsubscribe_source" text,
	"all_areas" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketing_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject" text NOT NULL,
	"body_text" text NOT NULL,
	"target_area_id" uuid,
	"status" "marketing_campaign_status" DEFAULT 'draft' NOT NULL,
	"created_by_user_id" text,
	"queued_by_user_id" text,
	"queued_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"recipient_count" integer DEFAULT 0 NOT NULL,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketing_sends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"user_id" text,
	"email" text NOT NULL,
	"is_test" boolean DEFAULT false NOT NULL,
	"status" "marketing_send_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"claimed_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"unsubscribe_token_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketing_sends_unsubscribe_token_hash_unique" UNIQUE("unsubscribe_token_hash")
);
--> statement-breakpoint
CREATE TABLE "service_areas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_areas_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "service_area_id" uuid;--> statement-breakpoint
ALTER TABLE "seasons" ADD COLUMN "service_area_id" uuid;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "mailing_address" text;--> statement-breakpoint
ALTER TABLE "email_preference_areas" ADD CONSTRAINT "email_preference_areas_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_preference_areas" ADD CONSTRAINT "email_preference_areas_service_area_id_service_areas_id_fk" FOREIGN KEY ("service_area_id") REFERENCES "public"."service_areas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_preferences" ADD CONSTRAINT "email_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_target_area_id_service_areas_id_fk" FOREIGN KEY ("target_area_id") REFERENCES "public"."service_areas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_queued_by_user_id_users_id_fk" FOREIGN KEY ("queued_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_sends" ADD CONSTRAINT "marketing_sends_campaign_id_marketing_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."marketing_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "marketing_sends" ADD CONSTRAINT "marketing_sends_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "marketing_sends_campaign_status_idx" ON "marketing_sends" USING btree ("campaign_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "marketing_sends_campaign_email_uq" ON "marketing_sends" USING btree ("campaign_id","email") WHERE not "marketing_sends"."is_test";--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_service_area_id_service_areas_id_fk" FOREIGN KEY ("service_area_id") REFERENCES "public"."service_areas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seasons" ADD CONSTRAINT "seasons_service_area_id_service_areas_id_fk" FOREIGN KEY ("service_area_id") REFERENCES "public"."service_areas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
INSERT INTO "service_areas" ("slug","name","sort_order") VALUES ('gold-beach','Gold Beach',0),('brookings','Brookings',1) ON CONFLICT DO NOTHING;
