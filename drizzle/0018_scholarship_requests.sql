CREATE TYPE "public"."scholarship_request_status" AS ENUM('pending', 'approved', 'declined', 'withdrawn');--> statement-breakpoint
CREATE TABLE "scholarship_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"registration_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"requested_by_user_id" text NOT NULL,
	"note" text,
	"status" "scholarship_request_status" DEFAULT 'pending' NOT NULL,
	"decided_by_user_id" text,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"closed_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scholarship_requests" ADD CONSTRAINT "scholarship_requests_registration_id_registrations_id_fk" FOREIGN KEY ("registration_id") REFERENCES "public"."registrations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scholarship_requests" ADD CONSTRAINT "scholarship_requests_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scholarship_requests" ADD CONSTRAINT "scholarship_requests_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scholarship_requests" ADD CONSTRAINT "scholarship_requests_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "scholarship_requests_open_idx" ON "scholarship_requests" USING btree ("registration_id") WHERE "scholarship_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "scholarship_requests_program_status_idx" ON "scholarship_requests" USING btree ("program_id","status");--> statement-breakpoint
CREATE INDEX "scholarship_requests_registration_idx" ON "scholarship_requests" USING btree ("registration_id");