ALTER TYPE "public"."subscription_period" ADD VALUE 'promotional';--> statement-breakpoint
ALTER TYPE "public"."subscription_period" ADD VALUE 'prepaid';--> statement-breakpoint
ALTER TABLE "connection" ADD COLUMN "webhook_secret" text;--> statement-breakpoint
ALTER TABLE "connection" ADD COLUMN "webhook_secret_version" integer;--> statement-breakpoint
ALTER TABLE "connection" ADD CONSTRAINT "connection_webhook_secret_sealed" CHECK (("connection"."webhook_secret" is null) = ("connection"."webhook_secret_version" is null));