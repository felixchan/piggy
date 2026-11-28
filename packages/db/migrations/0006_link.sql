CREATE TYPE "public"."link_channel" AS ENUM('city-page', 'video', 'story', 'post', 'site', 'other');--> statement-breakpoint
CREATE TABLE "link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"channel" "link_channel" NOT NULL,
	"name" text NOT NULL,
	"campaign" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp (3) with time zone,
	CONSTRAINT "link_project_campaign_key" UNIQUE("project_id","campaign"),
	CONSTRAINT "link_campaign_token" CHECK ("link"."campaign" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length("link"."campaign") <= 30)
);
--> statement-breakpoint
ALTER TABLE "link" ADD CONSTRAINT "link_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;