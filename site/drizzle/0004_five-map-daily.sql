CREATE TABLE "day_round" (
	"era" text NOT NULL,
	"number" integer NOT NULL,
	"round_no" integer NOT NULL,
	"map_id" text NOT NULL,
	"year" integer NOT NULL,
	"view_lon" real NOT NULL,
	"view_lat" real NOT NULL,
	CONSTRAINT "day_round_pkey" PRIMARY KEY("era","number","round_no"),
	CONSTRAINT "day_round_era_check" CHECK ("day_round"."era" in ('modern', 'classical-ancient', 'medieval', 'early-modern')),
	CONSTRAINT "day_round_number_check" CHECK ("day_round"."number" >= 1),
	CONSTRAINT "day_round_round_no_check" CHECK ("day_round"."round_no" between 1 and 5),
	CONSTRAINT "day_round_year_check" CHECK ("day_round"."year" <> 0),
	CONSTRAINT "day_round_map_id_check" CHECK ("day_round"."map_id" ~ '^m[0-9a-f]{12}$')
);
--> statement-breakpoint
ALTER TABLE "puzzle" DROP CONSTRAINT "puzzle_kind_check";--> statement-breakpoint
ALTER TABLE "puzzle" ADD COLUMN "round_day" integer;--> statement-breakpoint
ALTER TABLE "puzzle" ADD COLUMN "round_no" integer;--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_day_round_fk" FOREIGN KEY ("era","round_day","round_no") REFERENCES "public"."day_round"("era","number","round_no") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "puzzle_day_round_unique" ON "puzzle" USING btree ("era","round_day","round_no");--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_day_round_shape_check" CHECK ("puzzle"."kind" <> 'day_round' or ("puzzle"."round_day" is not null and "puzzle"."round_no" is not null and "puzzle"."round_no" between 1 and 5 and "puzzle"."player_id" is null and "puzzle"."daily_number" is null and "puzzle"."era_day" is null));--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_round_day_check" CHECK ("puzzle"."round_day" is null or "puzzle"."kind" = 'day_round');--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_round_no_check" CHECK ("puzzle"."round_no" is null or "puzzle"."kind" = 'day_round');--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_kind_check" CHECK ("puzzle"."kind" in ('daily', 'random', 'day_round'));