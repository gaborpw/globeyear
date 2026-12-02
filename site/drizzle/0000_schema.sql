CREATE TABLE "daily" (
	"number" integer PRIMARY KEY NOT NULL,
	"map_id" text NOT NULL,
	"year" integer NOT NULL,
	"view_lon" real NOT NULL,
	"view_lat" real NOT NULL,
	CONSTRAINT "daily_number_check" CHECK ("daily"."number" >= 1),
	CONSTRAINT "daily_map_id_check" CHECK ("daily"."map_id" ~ '^m[0-9a-f]{12}$')
);
--> statement-breakpoint
CREATE TABLE "player" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "puzzle" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"map_id" text NOT NULL,
	"year" integer NOT NULL,
	"view_lon" real NOT NULL,
	"view_lat" real NOT NULL,
	"daily_number" integer,
	"player_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "puzzle_kind_check" CHECK ("puzzle"."kind" in ('daily', 'random')),
	CONSTRAINT "puzzle_daily_shape_check" CHECK ("puzzle"."kind" <> 'daily' or ("puzzle"."daily_number" is not null and "puzzle"."player_id" is null)),
	CONSTRAINT "puzzle_random_shape_check" CHECK ("puzzle"."kind" <> 'random' or ("puzzle"."daily_number" is null and "puzzle"."player_id" is not null)),
	CONSTRAINT "puzzle_map_id_check" CHECK ("puzzle"."map_id" ~ '^m[0-9a-f]{12}$')
);
--> statement-breakpoint
CREATE TABLE "result" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"puzzle_id" uuid NOT NULL,
	"guess_year" integer NOT NULL,
	"distance" integer NOT NULL,
	"score" integer NOT NULL,
	"local_date" date NOT NULL,
	"took_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "result_player_puzzle_unique" UNIQUE("player_id","puzzle_id"),
	CONSTRAINT "result_distance_check" CHECK ("result"."distance" >= 0),
	CONSTRAINT "result_score_check" CHECK ("result"."score" between 0 and 100),
	CONSTRAINT "result_took_ms_check" CHECK ("result"."took_ms" between 0 and 86400000)
);
--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_daily_number_daily_number_fk" FOREIGN KEY ("daily_number") REFERENCES "public"."daily"("number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puzzle" ADD CONSTRAINT "puzzle_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result" ADD CONSTRAINT "result_player_id_player_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."player"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result" ADD CONSTRAINT "result_puzzle_id_puzzle_id_fk" FOREIGN KEY ("puzzle_id") REFERENCES "public"."puzzle"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "puzzle_daily_number_unique" ON "puzzle" USING btree ("daily_number") WHERE "puzzle"."kind" = 'daily';--> statement-breakpoint
CREATE INDEX "puzzle_player_id_idx" ON "puzzle" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "result_puzzle_id_idx" ON "result" USING btree ("puzzle_id");