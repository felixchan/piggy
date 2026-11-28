CREATE TYPE "public"."environment" AS ENUM('production', 'sandbox');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('queued', 'running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."import_trigger" AS ENUM('manual', 'schedule', 'webhook');--> statement-breakpoint
CREATE TYPE "public"."subscriber_event_type" AS ENUM('trial_started', 'trial_converted', 'trial_cancelled', 'purchased', 'renewed', 'cancelled', 'uncancelled', 'expired', 'billing_issue', 'refunded', 'product_changed');--> statement-breakpoint
CREATE TYPE "public"."subscription_period" AS ENUM('trial', 'intro', 'normal');--> statement-breakpoint
CREATE TABLE "fact" (
	"project_id" uuid NOT NULL,
	"source" text NOT NULL,
	"metric" text NOT NULL,
	"day" date NOT NULL,
	"dims" jsonb NOT NULL,
	"dims_key" text NOT NULL,
	"value" numeric NOT NULL,
	"import_id" uuid NOT NULL,
	CONSTRAINT "fact_pkey" PRIMARY KEY("project_id","source","metric","day","dims_key")
);
--> statement-breakpoint
CREATE TABLE "import" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"source" text NOT NULL,
	"window_from" date NOT NULL,
	"window_until" date NOT NULL,
	"trigger" "import_trigger" NOT NULL,
	"status" "import_status" DEFAULT 'queued' NOT NULL,
	"rows_written" integer DEFAULT 0 NOT NULL,
	"error" text,
	"queued_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp (3) with time zone,
	"finished_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "subscriber_event" (
	"project_id" uuid NOT NULL,
	"source" text NOT NULL,
	"event_id" text NOT NULL,
	"subscriber" text NOT NULL,
	"type" "subscriber_event_type" NOT NULL,
	"product" text,
	"period" "subscription_period",
	"price_usd" numeric,
	"country" text,
	"store" text,
	"environment" "environment" NOT NULL,
	"occurred_at" timestamp (3) with time zone NOT NULL,
	"expires_at" timestamp (3) with time zone,
	"received_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"import_id" uuid NOT NULL,
	CONSTRAINT "subscriber_event_pkey" PRIMARY KEY("project_id","source","event_id")
);
--> statement-breakpoint
ALTER TABLE "fact" ADD CONSTRAINT "fact_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fact" ADD CONSTRAINT "fact_import_id_import_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."import"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import" ADD CONSTRAINT "import_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriber_event" ADD CONSTRAINT "subscriber_event_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriber_event" ADD CONSTRAINT "subscriber_event_import_id_import_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."import"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fact_project_metric_day_idx" ON "fact" USING btree ("project_id","metric","day");--> statement-breakpoint
CREATE INDEX "import_project_source_idx" ON "import" USING btree ("project_id","source","queued_at" desc);--> statement-breakpoint
CREATE INDEX "subscriber_event_project_occurred_idx" ON "subscriber_event" USING btree ("project_id","occurred_at");