CREATE TABLE "auth_limit" (
	"key" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "auth_limit_key_window_start_pk" PRIMARY KEY("key","window_start"),
	CONSTRAINT "auth_limit_key_check" CHECK ("auth_limit"."key" ~ '^[A-Za-z0-9_-]{43}$'),
	CONSTRAINT "auth_limit_count_check" CHECK ("auth_limit"."count" >= 1),
	CONSTRAINT "auth_limit_window_check" CHECK ("auth_limit"."expires_at" > "auth_limit"."window_start")
);
--> statement-breakpoint
CREATE TABLE "login_code" (
	"email" text NOT NULL,
	"purpose" text NOT NULL,
	"code_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "login_code_pkey" PRIMARY KEY("email","purpose"),
	CONSTRAINT "login_code_purpose_check" CHECK ("login_code"."purpose" in ('sign-in', 'delete')),
	CONSTRAINT "login_code_email_check" CHECK ("login_code"."email" = lower("login_code"."email") and length("login_code"."email") <= 254 and "login_code"."email" ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
	CONSTRAINT "login_code_hash_check" CHECK ("login_code"."code_hash" ~ '^[A-Za-z0-9_-]{43}$'),
	CONSTRAINT "login_code_attempts_check" CHECK ("login_code"."attempts" between 0 and 5),
	CONSTRAINT "login_code_expires_check" CHECK ("login_code"."expires_at" > "login_code"."created_at" and "login_code"."expires_at" <= "login_code"."created_at" + interval '10 minutes')
);
--> statement-breakpoint
CREATE INDEX "auth_limit_expires_at_idx" ON "auth_limit" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "login_code_created_at_idx" ON "login_code" USING btree ("created_at");