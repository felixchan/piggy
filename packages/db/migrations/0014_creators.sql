CREATE TYPE "public"."creator_platform" AS ENUM('tiktok', 'instagram', 'youtube', 'x', 'other');--> statement-breakpoint
CREATE TYPE "public"."creator_stage" AS ENUM('candidate', 'contacted', 'replied', 'agreed', 'active', 'paused', 'ended', 'declined', 'opted_out');--> statement-breakpoint
CREATE TYPE "public"."deal_status" AS ENUM('approved', 'active', 'ended');--> statement-breakpoint
CREATE TYPE "public"."hold_reason" AS ENUM('post_undisclosed');--> statement-breakpoint
CREATE TYPE "public"."offer_status" AS ENUM('queued', 'making', 'active', 'deactivating', 'ended', 'failed');--> statement-breakpoint
CREATE TABLE "attribution" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"subscriber" text NOT NULL,
	"creator_id" uuid NOT NULL,
	"source" text NOT NULL,
	"event_id" text NOT NULL,
	"attributed_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "channel_measurement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"followers" integer NOT NULL,
	"engagement" numeric,
	"audience_countries" text[] NOT NULL,
	"measured_by" uuid,
	"measured_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creator" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"country" text NOT NULL,
	"stage" "creator_stage" DEFAULT 'candidate' NOT NULL,
	"word" text,
	"found_by" uuid,
	"email_source_url" text,
	"email_found_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp (3) with time zone,
	CONSTRAINT "creator_word" CHECK ("creator"."word" ~ '^[A-Z0-9]{1,20}$')
);
--> statement-breakpoint
CREATE TABLE "creator_channel" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"platform" "creator_platform" NOT NULL,
	"handle" text NOT NULL,
	"url" text NOT NULL,
	"followers" integer,
	"engagement" numeric,
	"audience_countries" text[] DEFAULT '{}'::text[] NOT NULL,
	"measured_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creator_note" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"written_by" uuid,
	"body" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creator_program" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean NOT NULL,
	"share_bps" integer NOT NULL,
	"window_months" integer NOT NULL,
	"free_period" text NOT NULL,
	"apple_subscription_id" text,
	"android_offer_tag" text,
	"fee_menu_cents" integer[] NOT NULL,
	"slot_days" integer NOT NULL,
	"slots_per_product" integer NOT NULL,
	"hold_days" integer NOT NULL,
	"minimum_cents" integer NOT NULL,
	"payday" integer NOT NULL,
	"refund_grace_days" integer NOT NULL,
	"territories" text[] NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"share_bps" integer NOT NULL,
	"window_months" integer NOT NULL,
	"free_period" text NOT NULL,
	"fee_cents" integer,
	"status" "deal_status" DEFAULT 'approved' NOT NULL,
	"proposal_id" uuid,
	"approved_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp (3) with time zone,
	"ended_at" timestamp (3) with time zone,
	CONSTRAINT "deal_share" CHECK ("deal"."share_bps" between 1 and 10000),
	CONSTRAINT "deal_window" CHECK ("deal"."window_months" > 0),
	CONSTRAINT "deal_fee" CHECK ("deal"."fee_cents" is null or "deal"."fee_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "earning" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attribution_id" uuid NOT NULL,
	"event_id" text NOT NULL,
	"type" "subscriber_event_type" NOT NULL,
	"proceeds_cents" integer NOT NULL,
	"share_bps" integer NOT NULL,
	"amount_cents" integer NOT NULL,
	"occurred_at" timestamp (3) with time zone NOT NULL,
	"payable_at" timestamp (3) with time zone NOT NULL,
	"payout_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hold" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"reason" "hold_reason" NOT NULL,
	"ref" text,
	"opened_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "offer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"product" text,
	"reference_name" text NOT NULL,
	"apple_offer_id" text,
	"custom_code_id" text,
	"status" "offer_status" DEFAULT 'queued' NOT NULL,
	"error" text,
	"starts_at" timestamp (3) with time zone,
	"ends_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offer_deal_id_unique" UNIQUE("deal_id")
);
--> statement-breakpoint
CREATE TABLE "offer_code" (
	"offer_id" uuid NOT NULL,
	"code" text NOT NULL,
	"batch_id" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"given_at" timestamp (3) with time zone,
	CONSTRAINT "offer_code_pkey" PRIMARY KEY("offer_id","code")
);
--> statement-breakpoint
CREATE TABLE "post" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_id" uuid NOT NULL,
	"url" text NOT NULL,
	"platform" "creator_platform" NOT NULL,
	"posted_on" date NOT NULL,
	"found_by" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "post_check" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"disclosed" boolean NOT NULL,
	"claims_ok" boolean NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"evidence_url" text,
	"checked_by" uuid,
	"checked_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "proposal" ADD COLUMN "changes" jsonb;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "released_reason" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "rule_key" text;--> statement-breakpoint
ALTER TABLE "attribution" ADD CONSTRAINT "attribution_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attribution" ADD CONSTRAINT "attribution_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_measurement" ADD CONSTRAINT "channel_measurement_channel_id_creator_channel_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."creator_channel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "channel_measurement" ADD CONSTRAINT "channel_measurement_measured_by_agent_id_fk" FOREIGN KEY ("measured_by") REFERENCES "public"."agent"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator" ADD CONSTRAINT "creator_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator" ADD CONSTRAINT "creator_found_by_agent_id_fk" FOREIGN KEY ("found_by") REFERENCES "public"."agent"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_channel" ADD CONSTRAINT "creator_channel_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_channel" ADD CONSTRAINT "creator_channel_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_note" ADD CONSTRAINT "creator_note_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_note" ADD CONSTRAINT "creator_note_written_by_agent_id_fk" FOREIGN KEY ("written_by") REFERENCES "public"."agent"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_program" ADD CONSTRAINT "creator_program_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deal" ADD CONSTRAINT "deal_proposal_id_proposal_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earning" ADD CONSTRAINT "earning_attribution_id_attribution_id_fk" FOREIGN KEY ("attribution_id") REFERENCES "public"."attribution"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hold" ADD CONSTRAINT "hold_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer" ADD CONSTRAINT "offer_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_code" ADD CONSTRAINT "offer_code_offer_id_offer_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post" ADD CONSTRAINT "post_found_by_agent_id_fk" FOREIGN KEY ("found_by") REFERENCES "public"."agent"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_check" ADD CONSTRAINT "post_check_post_id_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."post"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_check" ADD CONSTRAINT "post_check_checked_by_agent_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."agent"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attribution_project_subscriber_key" ON "attribution" USING btree ("project_id","subscriber");--> statement-breakpoint
CREATE INDEX "attribution_creator_idx" ON "attribution" USING btree ("creator_id");--> statement-breakpoint
CREATE INDEX "channel_measurement_channel_idx" ON "channel_measurement" USING btree ("channel_id","measured_at");--> statement-breakpoint
CREATE UNIQUE INDEX "creator_project_word_key" ON "creator" USING btree ("project_id","word");--> statement-breakpoint
CREATE INDEX "creator_project_stage_idx" ON "creator" USING btree ("project_id","stage");--> statement-breakpoint
CREATE UNIQUE INDEX "creator_channel_handle_key" ON "creator_channel" USING btree ("project_id","platform",lower("handle"));--> statement-breakpoint
CREATE INDEX "creator_channel_creator_idx" ON "creator_channel" USING btree ("creator_id");--> statement-breakpoint
CREATE INDEX "creator_note_creator_idx" ON "creator_note" USING btree ("creator_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "deal_one_running_key" ON "deal" USING btree ("creator_id") WHERE "deal"."status" <> 'ended';--> statement-breakpoint
CREATE UNIQUE INDEX "earning_attribution_event_key" ON "earning" USING btree ("attribution_id","event_id");--> statement-breakpoint
CREATE INDEX "earning_payable_idx" ON "earning" USING btree ("payable_at");--> statement-breakpoint
CREATE UNIQUE INDEX "hold_open_key" ON "hold" USING btree ("creator_id","reason","ref") WHERE "hold"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "offer_project_reference_idx" ON "offer" USING btree ("project_id","reference_name");--> statement-breakpoint
CREATE INDEX "offer_project_status_idx" ON "offer" USING btree ("project_id","status","created_at");--> statement-breakpoint
CREATE INDEX "post_creator_idx" ON "post" USING btree ("creator_id","posted_on");--> statement-breakpoint
CREATE INDEX "post_check_post_idx" ON "post_check" USING btree ("post_id","checked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "task_rule_key" ON "task" USING btree ("rule_key") WHERE "task"."rule_key" is not null;