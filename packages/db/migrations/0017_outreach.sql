CREATE TYPE "public"."message_author" AS ENUM('agent', 'owner', 'creator');--> statement-breakpoint
CREATE TYPE "public"."message_direction" AS ENUM('out', 'in');--> statement-breakpoint
CREATE TYPE "public"."message_kind" AS ENUM('pitch', 'follow_up', 'reply');--> statement-breakpoint
CREATE TYPE "public"."message_status" AS ENUM('queued', 'sent', 'failed', 'received');--> statement-breakpoint
CREATE TYPE "public"."reply_class" AS ENUM('interested', 'question', 'later', 'not_interested');--> statement-breakpoint
CREATE TYPE "public"."suppression_reason" AS ENUM('unsubscribed', 'stopped', 'not_interested', 'bounced', 'complained');--> statement-breakpoint
CREATE TYPE "public"."thread_status" AS ENUM('open', 'replied', 'closed');--> statement-breakpoint
CREATE TABLE "mailbox" (
	"connection_id" uuid PRIMARY KEY NOT NULL,
	"history_id" text,
	"read_at" timestamp (3) with time zone,
	"paused_at" timestamp (3) with time zone,
	"paused_reason" text
);
--> statement-breakpoint
CREATE TABLE "message" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" uuid NOT NULL,
	"direction" "message_direction" NOT NULL,
	"author" "message_author" NOT NULL,
	"agent_id" uuid,
	"kind" "message_kind",
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" "message_status" NOT NULL,
	"scheduled_for" timestamp (3) with time zone,
	"sent_at" timestamp (3) with time zone,
	"gmail_message_id" text,
	"rfc822_message_id" text,
	"unsubscribe_url" text,
	"error" text,
	"class" "reply_class",
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_outgoing_kind" CHECK (("message"."direction" = 'out') = ("message"."kind" is not null))
);
--> statement-breakpoint
CREATE TABLE "suppression" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"address_hash" text NOT NULL,
	"reason" "suppression_reason" NOT NULL,
	"message_id" uuid,
	"at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "thread" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"creator_id" uuid NOT NULL,
	"connection_id" uuid,
	"address" text NOT NULL,
	"subject" text NOT NULL,
	"gmail_thread_id" text,
	"status" "thread_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "outreach_daily_cap" integer NOT NULL DEFAULT 30;--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "outreach_daily_cap" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "outreach_ramp" jsonb NOT NULL DEFAULT '[{"fromDay":0,"cap":5},{"fromDay":7,"cap":10},{"fromDay":14,"cap":15},{"fromDay":21,"cap":20},{"fromDay":28,"cap":30}]'::jsonb;--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "outreach_ramp" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "outreach_window" jsonb NOT NULL DEFAULT '{"days":["mon","tue","wed","thu","fri"],"from":9,"until":17}'::jsonb;--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "outreach_window" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "follow_up_days" integer[] NOT NULL DEFAULT '{4,7}'::integer[];--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "follow_up_days" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "max_follow_ups" integer NOT NULL DEFAULT 2;--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "max_follow_ups" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "pitch_reviews" integer NOT NULL DEFAULT 20;--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "pitch_reviews" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "outreach_link_hosts" text[] NOT NULL DEFAULT '{}'::text[];--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "outreach_link_hosts" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "mailbox" ADD CONSTRAINT "mailbox_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_thread_id_thread_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."thread"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message" ADD CONSTRAINT "message_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppression" ADD CONSTRAINT "suppression_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppression" ADD CONSTRAINT "suppression_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "thread" ADD CONSTRAINT "thread_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_thread_idx" ON "message" USING btree ("thread_id","created_at");--> statement-breakpoint
CREATE INDEX "message_due_idx" ON "message" USING btree ("status","scheduled_for");--> statement-breakpoint
CREATE UNIQUE INDEX "message_gmail_key" ON "message" USING btree ("thread_id","gmail_message_id") WHERE "message"."gmail_message_id" is not null;--> statement-breakpoint
CREATE INDEX "message_rfc822_idx" ON "message" USING btree ("rfc822_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "suppression_project_address_key" ON "suppression" USING btree ("project_id","address_hash");--> statement-breakpoint
CREATE INDEX "thread_project_created_idx" ON "thread" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "thread_creator_idx" ON "thread" USING btree ("creator_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "thread_gmail_key" ON "thread" USING btree ("connection_id","gmail_thread_id") WHERE "thread"."gmail_thread_id" is not null;