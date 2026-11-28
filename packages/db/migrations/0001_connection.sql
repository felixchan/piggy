CREATE TYPE "public"."connection_status" AS ENUM('unchecked', 'ok', 'failing');--> statement-breakpoint
CREATE TABLE "connection" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"settings" jsonb NOT NULL,
	"secret" text,
	"secret_version" integer,
	"status" "connection_status" DEFAULT 'unchecked' NOT NULL,
	"last_checked_at" timestamp (3) with time zone,
	"last_error" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connection_project_kind_key" UNIQUE("project_id","kind"),
	CONSTRAINT "connection_secret_sealed" CHECK (("connection"."secret" is null) = ("connection"."secret_version" is null))
);
--> statement-breakpoint
ALTER TABLE "connection" ADD CONSTRAINT "connection_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connection_status_idx" ON "connection" USING btree ("status");