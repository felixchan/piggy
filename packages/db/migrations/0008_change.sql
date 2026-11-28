CREATE TYPE "public"."change_kind" AS ENUM('listing', 'price', 'release', 'campaign', 'post', 'other');--> statement-breakpoint
CREATE TYPE "public"."experiment_rate" AS ENUM('page_views', 'downloads', 'trials', 'paid');--> statement-breakpoint
CREATE TABLE "change" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"day" date NOT NULL,
	"kind" "change_kind" NOT NULL,
	"title" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"ref" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "change_project_id_key" UNIQUE("project_id","id")
);
--> statement-breakpoint
CREATE TABLE "experiment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"change_id" uuid NOT NULL,
	"question" text NOT NULL,
	"rate" "experiment_rate" NOT NULL,
	"days" integer DEFAULT 14 NOT NULL,
	"settle" integer DEFAULT 2 NOT NULL,
	"filter" jsonb,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "experiment_days" CHECK ("experiment"."days" > 0),
	CONSTRAINT "experiment_settle" CHECK ("experiment"."settle" >= 0)
);
--> statement-breakpoint
ALTER TABLE "change" ADD CONSTRAINT "change_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "experiment" ADD CONSTRAINT "experiment_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "experiment" ADD CONSTRAINT "experiment_change_fk" FOREIGN KEY ("project_id","change_id") REFERENCES "public"."change"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "change_project_day_idx" ON "change" USING btree ("project_id","day");--> statement-breakpoint
CREATE INDEX "experiment_change_idx" ON "experiment" USING btree ("change_id");