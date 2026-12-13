CREATE TYPE "public"."loot_kind" AS ENUM('currency', 'item');--> statement-breakpoint
CREATE TYPE "public"."loot_state" AS ENUM('GROUND', 'PICKED', 'EXPIRED');--> statement-breakpoint
CREATE TABLE "command_receipts" (
	"character_id" text NOT NULL,
	"session_epoch" text NOT NULL,
	"request_key" text NOT NULL,
	"type" text NOT NULL,
	"fingerprint" text NOT NULL,
	"result_code" text NOT NULL,
	"changed" boolean NOT NULL,
	"version" bigint NOT NULL,
	CONSTRAINT "command_receipts_identity_pk" PRIMARY KEY("character_id","session_epoch","request_key"),
	CONSTRAINT "command_receipts_key_check" CHECK (octet_length("command_receipts"."request_key") between 1 and 1024),
	CONSTRAINT "command_receipts_version_check" CHECK ("command_receipts"."version" between 0 and 9007199254740991),
	CONSTRAINT "command_receipts_changed_check" CHECK (not "command_receipts"."changed" or "command_receipts"."result_code" = 'CONFIRMED')
);
--> statement-breakpoint
CREATE TABLE "monster_deaths" (
	"id" text PRIMARY KEY NOT NULL,
	"balance_version" text NOT NULL,
	"frozen" json NOT NULL,
	"committed_at" bigint NOT NULL,
	CONSTRAINT "monster_deaths_ids_check" CHECK (octet_length("monster_deaths"."id") between 1 and 512 and octet_length("monster_deaths"."balance_version") between 1 and 512),
	CONSTRAINT "monster_deaths_committed_at_check" CHECK ("monster_deaths"."committed_at" between 0 and 9007199254740991),
	CONSTRAINT "monster_deaths_frozen_check" CHECK (json_typeof("monster_deaths"."frozen") = 'object')
);
--> statement-breakpoint
CREATE TABLE "personal_loot" (
	"id" text PRIMARY KEY NOT NULL,
	"death_id" text NOT NULL,
	"character_id" text NOT NULL,
	"table_entry_id" text NOT NULL,
	"map_id" text NOT NULL,
	"delivery_instance_id" text NOT NULL,
	"x" double precision NOT NULL,
	"y" double precision NOT NULL,
	"state" "loot_state" NOT NULL,
	"expires_at" bigint NOT NULL,
	"kind" "loot_kind" NOT NULL,
	"currency_amount" integer,
	"definition_id" text,
	"quantity" integer,
	CONSTRAINT "personal_loot_source_unique" UNIQUE("death_id","character_id","table_entry_id"),
	CONSTRAINT "personal_loot_ids_check" CHECK (octet_length("personal_loot"."id") between 1 and 512 and octet_length("personal_loot"."table_entry_id") between 1 and 512 and octet_length("personal_loot"."map_id") between 1 and 512 and octet_length("personal_loot"."delivery_instance_id") between 1 and 512),
	CONSTRAINT "personal_loot_expiry_check" CHECK ("personal_loot"."expires_at" between 0 and 9007199254740991),
	CONSTRAINT "personal_loot_position_check" CHECK ("personal_loot"."x" > '-Infinity' and "personal_loot"."x" < 'Infinity' and "personal_loot"."y" > '-Infinity' and "personal_loot"."y" < 'Infinity'),
	CONSTRAINT "personal_loot_content_check" CHECK ((
      "personal_loot"."kind" = 'currency' and "personal_loot"."currency_amount" is not null and "personal_loot"."currency_amount" between 1 and 2147483647
      and "personal_loot"."definition_id" is null and "personal_loot"."quantity" is null
    ) or (
      "personal_loot"."kind" = 'item' and "personal_loot"."currency_amount" is null and "personal_loot"."definition_id" is not null and octet_length("personal_loot"."definition_id") between 1 and 512
      and "personal_loot"."quantity" is not null and "personal_loot"."quantity" between 1 and 99
    ))
);
--> statement-breakpoint
CREATE TABLE "reward_grants" (
	"death_id" text NOT NULL,
	"character_id" text NOT NULL,
	"group_pool" bigint NOT NULL,
	"exp" bigint NOT NULL,
	"changed" boolean NOT NULL,
	"resulting_version" bigint NOT NULL,
	CONSTRAINT "reward_grants_death_recipient_pk" PRIMARY KEY("death_id","character_id"),
	CONSTRAINT "reward_grants_numbers_check" CHECK ("reward_grants"."group_pool" between 0 and 9007199254740991 and "reward_grants"."exp" between 0 and 9007199254740991 and "reward_grants"."resulting_version" between 0 and 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "command_receipts" ADD CONSTRAINT "command_receipts_lease_fk" FOREIGN KEY ("character_id","session_epoch") REFERENCES "public"."play_sessions"("character_id","session_epoch") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_loot" ADD CONSTRAINT "personal_loot_grant_fk" FOREIGN KEY ("death_id","character_id") REFERENCES "public"."reward_grants"("death_id","character_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_grants" ADD CONSTRAINT "reward_grants_death_id_monster_deaths_id_fk" FOREIGN KEY ("death_id") REFERENCES "public"."monster_deaths"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reward_grants" ADD CONSTRAINT "reward_grants_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "personal_loot_ground_owner_expiry_idx" ON "personal_loot" USING btree ("character_id","expires_at") WHERE "personal_loot"."state" = 'GROUND';--> statement-breakpoint
CREATE INDEX "personal_loot_ground_expiry_idx" ON "personal_loot" USING btree ("expires_at") WHERE "personal_loot"."state" = 'GROUND';--> statement-breakpoint
CREATE INDEX "reward_grants_character_idx" ON "reward_grants" USING btree ("character_id");