CREATE TYPE "public"."email_kind" AS ENUM('sign_in', 'statement', 'payout_failed', 'invitation');--> statement-breakpoint
CREATE TYPE "public"."email_status" AS ENUM('queued', 'sending', 'sent', 'failed');--> statement-breakpoint
CREATE TABLE "agreement_acceptance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deal_id" uuid NOT NULL,
	"creator_id" uuid NOT NULL,
	"version" text NOT NULL,
	"text_hash" text NOT NULL,
	"typed_name" text NOT NULL,
	"accepted_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agreement_acceptance_deal_id_unique" UNIQUE("deal_id")
);
--> statement-breakpoint
CREATE TABLE "creator_account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp (3) with time zone,
	"refresh_token_expires_at" timestamp (3) with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "creator_session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "creator_session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "creator_user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "creator_user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "creator_verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"key" text NOT NULL,
	"kind" "email_kind" NOT NULL,
	"creator_id" uuid,
	"to" text NOT NULL,
	"subject" text NOT NULL,
	"text_body" text NOT NULL,
	"html_body" text NOT NULL,
	"status" "email_status" DEFAULT 'queued' NOT NULL,
	"message_id" text,
	"error" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "portal_limit" (
	"key" text NOT NULL,
	"window_start" timestamp (3) with time zone NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "portal_limit_pkey" PRIMARY KEY("key","window_start")
);
--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "go_host" text;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "creators_host" text;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "android_package" text;--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "agreement_version" text;--> statement-breakpoint
ALTER TABLE "payee" ADD COLUMN "send_email" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "theme" jsonb;--> statement-breakpoint
ALTER TABLE "agreement_acceptance" ADD CONSTRAINT "agreement_acceptance_deal_id_deal_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."deal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement_acceptance" ADD CONSTRAINT "agreement_acceptance_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_account" ADD CONSTRAINT "creator_account_user_id_creator_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."creator_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_session" ADD CONSTRAINT "creator_session_user_id_creator_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."creator_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email" ADD CONSTRAINT "email_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email" ADD CONSTRAINT "email_creator_id_creator_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."creator"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "creator_account_user_idx" ON "creator_account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "creator_session_user_idx" ON "creator_session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "creator_verification_identifier_idx" ON "creator_verification" USING btree ("identifier");--> statement-breakpoint
CREATE UNIQUE INDEX "email_key" ON "email" USING btree ("key");--> statement-breakpoint
CREATE INDEX "email_due_idx" ON "email" USING btree ("project_id","created_at") WHERE "email"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "portal_limit_expires_idx" ON "portal_limit" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "offer_code_free_idx" ON "offer_code" USING btree ("offer_id","expires_at") WHERE "offer_code"."given_at" is null;--> statement-breakpoint
ALTER TABLE "creator_program" ADD CONSTRAINT "creator_program_go_host_unique" UNIQUE("go_host");--> statement-breakpoint
ALTER TABLE "creator_program" ADD CONSTRAINT "creator_program_creators_host_unique" UNIQUE("creators_host");