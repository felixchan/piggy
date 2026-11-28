CREATE TYPE "public"."invite_status" AS ENUM('asked', 'created', 'completed', 'expired', 'declined');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('ach', 'internationalWire');--> statement-breakpoint
CREATE TYPE "public"."payout_status" AS ENUM('approved', 'sending', 'awaiting_mercury', 'pending', 'sent', 'failed');--> statement-breakpoint
ALTER TYPE "public"."hold_reason" ADD VALUE 'no_tax_form';--> statement-breakpoint
CREATE TABLE "payee" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"invite_id" text,
	"onboarding_url" text,
	"invite_status" "invite_status" DEFAULT 'asked' NOT NULL,
	"recipient_id" text,
	"payment_method" "payment_method" NOT NULL,
	"tax_form_on_file_at" timestamp (3) with time zone,
	"tax_form_expires_at" timestamp (3) with time zone,
	"error" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payee_creator_id_unique" UNIQUE("creator_id")
);
--> statement-breakpoint
CREATE TABLE "payout" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"period" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"payment_method" "payment_method" NOT NULL,
	"status" "payout_status" DEFAULT 'approved' NOT NULL,
	"request_id" text,
	"transaction_id" text,
	"error" text,
	"proposal_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp (3) with time zone,
	CONSTRAINT "payout_amount" CHECK ("payout"."amount_cents" > 0),
	CONSTRAINT "payout_period" CHECK ("payout"."period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "statement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"payout_id" uuid NOT NULL,
	"period" text NOT NULL,
	"payments_cents" integer NOT NULL,
	"refunds_cents" integer NOT NULL,
	"amount_cents" integer NOT NULL,
	"lines" integer NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp (3) with time zone,
	CONSTRAINT "statement_payout_id_unique" UNIQUE("payout_id"),
	CONSTRAINT "statement_sums" CHECK ("statement"."payments_cents" + "statement"."refunds_cents" = "statement"."amount_cents")
);
--> statement-breakpoint
ALTER TABLE "proposal" ALTER COLUMN "proposed_by" DROP NOT NULL;--> statement-breakpoint
-- A program already made takes core's defaults for the three new settings
-- (programSettings: 200000, 35, 1000); the column keeps no default after.
ALTER TABLE "creator_program" ADD COLUMN "tax_threshold_cents" integer NOT NULL DEFAULT 200000;--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "tax_threshold_cents" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "check_lag_days" integer NOT NULL DEFAULT 35;--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "check_lag_days" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "check_threshold_bps" integer NOT NULL DEFAULT 1000;--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "check_threshold_bps" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "payee" ADD CONSTRAINT "payee_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout" ADD CONSTRAINT "payout_proposal_id_proposal_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement" ADD CONSTRAINT "statement_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "statement" ADD CONSTRAINT "statement_payout_id_payout_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payout"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payout_creator_period_key" ON "payout" USING btree ("creator_id","period");--> statement-breakpoint
CREATE INDEX "payout_project_status_idx" ON "payout" USING btree ("project_id","status");--> statement-breakpoint
CREATE INDEX "statement_creator_idx" ON "statement" USING btree ("creator_id","created_at");