CREATE TYPE "public"."action_actor" AS ENUM('agent', 'owner');--> statement-breakpoint
CREATE TYPE "public"."action_outcome" AS ENUM('ok', 'refused', 'failed');--> statement-breakpoint
CREATE TYPE "public"."proposal_status" AS ENUM('waiting', 'approved', 'declined', 'expired', 'failed');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('open', 'claimed', 'done', 'dropped');--> statement-breakpoint
CREATE TABLE "action" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor" "action_actor" NOT NULL,
	"agent_id" uuid,
	"tool" text NOT NULL,
	"project_id" uuid,
	"input" jsonb,
	"outcome" "action_outcome" NOT NULL,
	"reason" text,
	"ref" text,
	"idempotency_key" text,
	"result" jsonb,
	"day" date,
	"count" integer DEFAULT 1 NOT NULL,
	"at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "action_actor_agent" CHECK (("action"."actor" = 'agent') = ("action"."agent_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "agent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"title" text NOT NULL,
	"scopes" text[] NOT NULL,
	"caps" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"projects" text[] DEFAULT '{}'::text[] NOT NULL,
	"key_hash" text NOT NULL,
	"key_prefix" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp (3) with time zone,
	"last_seen_at" timestamp (3) with time zone,
	CONSTRAINT "agent_name_unique" UNIQUE("name"),
	CONSTRAINT "agent_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "proposal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"summary" text NOT NULL,
	"proposed_by" uuid NOT NULL,
	"status" "proposal_status" DEFAULT 'waiting' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"decided_at" timestamp (3) with time zone,
	"applied_at" timestamp (3) with time zone,
	"ref" text,
	"error" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "task" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"assignee" uuid,
	"status" "task_status" DEFAULT 'open' NOT NULL,
	"claimed_by" uuid,
	"claimed_at" timestamp (3) with time zone,
	"result" text,
	"done_at" timestamp (3) with time zone,
	"due_at" timestamp (3) with time zone,
	"created_by" text DEFAULT 'owner' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "action" ADD CONSTRAINT "action_agent_id_agent_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."agent"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action" ADD CONSTRAINT "action_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal" ADD CONSTRAINT "proposal_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal" ADD CONSTRAINT "proposal_proposed_by_agent_id_fk" FOREIGN KEY ("proposed_by") REFERENCES "public"."agent"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_assignee_agent_id_fk" FOREIGN KEY ("assignee") REFERENCES "public"."agent"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_claimed_by_agent_id_fk" FOREIGN KEY ("claimed_by") REFERENCES "public"."agent"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "action_idempotency_key" ON "action" USING btree ("agent_id","idempotency_key") WHERE "action"."idempotency_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "action_reads_key" ON "action" USING btree ("agent_id","tool","day") WHERE "action"."day" is not null;--> statement-breakpoint
CREATE INDEX "action_agent_at_idx" ON "action" USING btree ("agent_id","at");--> statement-breakpoint
CREATE INDEX "proposal_status_created_idx" ON "proposal" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "proposal_proposed_by_idx" ON "proposal" USING btree ("proposed_by","created_at");--> statement-breakpoint
CREATE INDEX "task_status_created_idx" ON "task" USING btree ("status","created_at");