CREATE TABLE "era_daily" (
	"era" text NOT NULL,
	"number" integer NOT NULL,
	"map_id" text NOT NULL,
	"year" integer NOT NULL,
	"view_lon" real NOT NULL,
	"view_lat" real NOT NULL,
	CONSTRAINT "era_daily_pkey" PRIMARY KEY("era","number"),
	CONSTRAINT "era_daily_era_check" CHECK ("era_daily"."era" in ('classical-ancient', 'medieval', 'early-modern')),
	CONSTRAINT "era_daily_number_check" CHECK ("era_daily"."number" >= 1),
	CONSTRAINT "era_daily_year_check" CHECK ("era_daily"."year" <> 0),
	CONSTRAINT "era_daily_map_id_check" CHECK ("era_daily"."map_id" ~ '^m[0-9a-f]{12}$')
);
--> statement-breakpoint
ALTER TABLE "puzzle" DROP CONSTRAINT "puzzle_daily_shape_check";--> statement-breakpoint
ALTER TABLE "puzzle" ADD COLUMN "era" text DEFAULT 'modern' NOT NULL;--> statement-breakpoint
ALTER TABLE "puzzle" ADD COLUMN "era_day" integer;--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_era_day_fk" FOREIGN KEY ("era","era_day") REFERENCES "public"."era_daily"("era","number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "puzzle_era_day_unique" ON "puzzle" USING btree ("era","era_day");--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_era_check" CHECK ("puzzle"."era" in ('modern', 'classical-ancient', 'medieval', 'early-modern'));--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_era_day_check" CHECK ("puzzle"."era_day" is null or "puzzle"."kind" = 'daily');--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_daily_shape_check" CHECK ("puzzle"."kind" <> 'daily' or ("puzzle"."player_id" is null and (("puzzle"."era" = 'modern' and "puzzle"."daily_number" is not null and "puzzle"."era_day" is null) or ("puzzle"."era" <> 'modern' and "puzzle"."daily_number" is null and "puzzle"."era_day" is not null))));