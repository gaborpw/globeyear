ALTER TABLE "puzzle" DROP CONSTRAINT "puzzle_random_shape_check";--> statement-breakpoint
ALTER TABLE "puzzle" DROP CONSTRAINT "puzzle_player_id_player_id_fk";
--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_random_shape_check" CHECK ("puzzle"."kind" <> 'random' or "puzzle"."daily_number" is null);