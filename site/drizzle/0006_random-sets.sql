CREATE TABLE "random_set" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"era" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "random_set_era_check" CHECK ("random_set"."era" in ('modern', 'classical-ancient', 'medieval', 'early-modern'))
);
--> statement-breakpoint
ALTER TABLE "puzzle" DROP CONSTRAINT "puzzle_round_no_check";--> statement-breakpoint
ALTER TABLE "puzzle" ADD COLUMN "set_id" uuid;--> statement-breakpoint
ALTER TABLE "random_set" ADD CONSTRAINT "random_set_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "random_set_player_era_idx" ON "random_set" USING btree ("player_id","era","created_at");--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_set_id_random_set_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."random_set"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "puzzle_set_round_unique" ON "puzzle" USING btree ("set_id","round_no");--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_set_shape_check" CHECK ("puzzle"."set_id" is null or ("puzzle"."kind" = 'random' and "puzzle"."round_no" is not null and "puzzle"."round_no" between 1 and 5));--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_round_no_check" CHECK ("puzzle"."round_no" is null or "puzzle"."kind" = 'day_round' or ("puzzle"."kind" = 'random' and "puzzle"."set_id" is not null));