CREATE TABLE "all_eras_round" (
	"number" integer NOT NULL,
	"round_no" integer NOT NULL,
	"era" text NOT NULL,
	"map_id" text NOT NULL,
	"year" integer NOT NULL,
	"view_lon" real NOT NULL,
	"view_lat" real NOT NULL,
	CONSTRAINT "all_eras_round_pkey" PRIMARY KEY("number","round_no"),
	CONSTRAINT "all_eras_round_era_unique" UNIQUE("number","round_no","era"),
	CONSTRAINT "all_eras_round_era_check" CHECK ("all_eras_round"."era" in ('modern', 'classical-ancient', 'medieval', 'early-modern')),
	CONSTRAINT "all_eras_round_number_check" CHECK ("all_eras_round"."number" >= 1),
	CONSTRAINT "all_eras_round_round_no_check" CHECK ("all_eras_round"."round_no" between 1 and 5),
	CONSTRAINT "all_eras_round_year_check" CHECK ("all_eras_round"."year" <> 0),
	CONSTRAINT "all_eras_round_map_id_check" CHECK ("all_eras_round"."map_id" ~ '^m[0-9a-f]{12}$')
);
--> statement-breakpoint
ALTER TABLE "puzzle" DROP CONSTRAINT "puzzle_kind_check";--> statement-breakpoint
ALTER TABLE "puzzle" DROP CONSTRAINT "puzzle_round_no_check";--> statement-breakpoint
ALTER TABLE "puzzle" ADD COLUMN "all_eras_day" integer;--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_all_eras_round_fk" FOREIGN KEY ("all_eras_day","round_no","era") REFERENCES "public"."all_eras_round"("number","round_no","era") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "puzzle_all_eras_round_unique" ON "puzzle" USING btree ("all_eras_day","round_no");--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_all_eras_shape_check" CHECK ("puzzle"."kind" <> 'all_eras_round' or ("puzzle"."all_eras_day" is not null and "puzzle"."round_no" is not null and "puzzle"."round_no" between 1 and 5 and "puzzle"."player_id" is null and "puzzle"."daily_number" is null and "puzzle"."era_day" is null and "puzzle"."round_day" is null and "puzzle"."set_id" is null));--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_all_eras_day_check" CHECK ("puzzle"."all_eras_day" is null or "puzzle"."kind" = 'all_eras_round');--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_kind_check" CHECK ("puzzle"."kind" in ('daily', 'random', 'day_round', 'all_eras_round'));--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_round_no_check" CHECK ("puzzle"."round_no" is null or "puzzle"."kind" = 'day_round' or "puzzle"."kind" = 'all_eras_round' or ("puzzle"."kind" = 'random' and "puzzle"."set_id" is not null));