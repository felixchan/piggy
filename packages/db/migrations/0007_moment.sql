CREATE TABLE "moment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"countries" text[] NOT NULL,
	"date" date NOT NULL,
	"until" date,
	"lead_days" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moment_until_after_date" CHECK ("moment"."until" is null or "moment"."until" >= "moment"."date"),
	CONSTRAINT "moment_lead_days" CHECK ("moment"."lead_days" between 0 and 366),
	CONSTRAINT "moment_countries" CHECK (cardinality("moment"."countries") > 0)
);
--> statement-breakpoint
ALTER TABLE "moment" ADD CONSTRAINT "moment_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "moment_project_date_idx" ON "moment" USING btree ("project_id","date");