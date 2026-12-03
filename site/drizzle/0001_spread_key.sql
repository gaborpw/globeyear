ALTER TABLE "result" ADD COLUMN "spread_key" text;--> statement-breakpoint
CREATE INDEX "result_puzzle_spread_key_idx" ON "result" USING btree ("puzzle_id","spread_key") WHERE "result"."spread_key" is not null;--> statement-breakpoint
ALTER TABLE "result" ADD CONSTRAINT "result_spread_key_check" CHECK ("result"."spread_key" is null or "result"."spread_key" ~ '^[A-Za-z0-9_-]{43}$');