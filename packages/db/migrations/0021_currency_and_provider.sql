ALTER TABLE "subscriber_event" RENAME COLUMN "price_usd" TO "price";--> statement-breakpoint
ALTER TABLE "subscriber_event" RENAME COLUMN "proceeds_usd" TO "proceeds";--> statement-breakpoint
UPDATE "fact" SET "metric" = CASE "metric"
	WHEN 'store.proceeds_usd' THEN 'store.proceeds'
	WHEN 'subs.mrr_usd' THEN 'subs.mrr'
	WHEN 'subs.revenue_usd' THEN 'subs.revenue'
END
WHERE "metric" IN ('store.proceeds_usd', 'subs.mrr_usd', 'subs.revenue_usd');--> statement-breakpoint
ALTER TYPE "public"."payout_status" RENAME VALUE 'awaiting_mercury' TO 'awaiting_approval';--> statement-breakpoint
ALTER TABLE "payee" ALTER COLUMN "payment_method" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "payout" ALTER COLUMN "payment_method" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."payment_method";--> statement-breakpoint
ALTER TABLE "creator_program" ADD COLUMN "payout_provider" text DEFAULT 'mercury' NOT NULL;--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "payout_provider" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "creator_program" ALTER COLUMN "tax_threshold_cents" DROP NOT NULL;
