CREATE TABLE "referral_count" (
	"day" date NOT NULL,
	"tag" text NOT NULL,
	"visits" integer NOT NULL,
	CONSTRAINT "referral_count_day_tag_pk" PRIMARY KEY("day","tag"),
	CONSTRAINT "referral_count_tag_check" CHECK ("referral_count"."tag" ~ '^[a-z0-9-]{1,24}$'),
	CONSTRAINT "referral_count_visits_check" CHECK ("referral_count"."visits" >= 1)
);
