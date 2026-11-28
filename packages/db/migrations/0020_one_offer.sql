ALTER TYPE "public"."hold_reason" ADD VALUE 'apple_count';--> statement-breakpoint
DROP TABLE "offer" CASCADE;--> statement-breakpoint
DROP TABLE "offer_code" CASCADE;--> statement-breakpoint
ALTER TABLE "creator_program" DROP COLUMN "slot_days";--> statement-breakpoint
ALTER TABLE "creator_program" DROP COLUMN "slots_per_product";--> statement-breakpoint
DROP TYPE "public"."offer_status";--> statement-breakpoint
CREATE TYPE "public"."code_status" AS ENUM('waiting', 'making', 'active', 'deactivating', 'ended', 'failed');--> statement-breakpoint
CREATE TYPE "public"."program_offer_status" AS ENUM('making', 'active', 'failed');--> statement-breakpoint
CREATE TABLE "creator_code" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"apple_code_id" text,
	"status" "code_status" DEFAULT 'waiting' NOT NULL,
	"error" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "creator_code_deal_id_unique" UNIQUE("deal_id")
);
--> statement-breakpoint
CREATE TABLE "program_offer" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"product" text NOT NULL,
	"free_period" text NOT NULL,
	"reference_name" text NOT NULL,
	"apple_offer_id" text,
	"status" "program_offer_status" DEFAULT 'making' NOT NULL,
	"error" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "creator_code" ADD CONSTRAINT "creator_code_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_code" ADD CONSTRAINT "creator_code_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_offer" ADD CONSTRAINT "program_offer_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "creator_code_project_status_idx" ON "creator_code" USING btree ("project_id","status","created_at");