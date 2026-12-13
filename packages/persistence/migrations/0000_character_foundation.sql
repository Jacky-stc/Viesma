CREATE TYPE "public"."equipment_slot" AS ENUM('weapon', 'armor', 'accessory');--> statement-breakpoint
CREATE TYPE "public"."play_session_status" AS ENUM('ACTIVE', 'GRACE', 'CLOSED');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"normalized_handle" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_normalized_handle_unique" UNIQUE("normalized_handle")
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "characters" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"level" integer NOT NULL,
	"exp_within_level" integer NOT NULL,
	"str" bigint NOT NULL,
	"dex" bigint NOT NULL,
	"int" bigint NOT NULL,
	"luk" bigint NOT NULL,
	"unspent_ap" integer NOT NULL,
	"currency" integer NOT NULL,
	"version" bigint NOT NULL,
	CONSTRAINT "characters_normalized_name_unique" UNIQUE("normalized_name"),
	CONSTRAINT "characters_owner_id_unique" UNIQUE("account_id","id"),
	CONSTRAINT "characters_id_check" CHECK (octet_length("characters"."id") between 1 and 512),
	CONSTRAINT "characters_level_check" CHECK ("characters"."level" between 1 and 1000),
	CONSTRAINT "characters_progression_check" CHECK ("characters"."exp_within_level" >= 0 and "characters"."unspent_ap" >= 0),
	CONSTRAINT "characters_attributes_check" CHECK ("characters"."str" between 0 and 9007199254740991 and "characters"."dex" between 0 and 9007199254740991 and "characters"."int" between 0 and 9007199254740991 and "characters"."luk" between 0 and 9007199254740991),
	CONSTRAINT "characters_currency_check" CHECK ("characters"."currency" between 0 and 2147483647),
	CONSTRAINT "characters_version_check" CHECK ("characters"."version" between 0 and 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "inventory_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"character_id" text NOT NULL,
	"item_instance_id" text,
	"definition_id" text NOT NULL,
	"quantity" integer NOT NULL,
	"metadata" json NOT NULL,
	"bag_slot" integer,
	"equipment_slot" "equipment_slot",
	CONSTRAINT "inventory_items_item_instance_id_unique" UNIQUE("item_instance_id"),
	CONSTRAINT "inventory_items_ids_check" CHECK (octet_length("inventory_items"."definition_id") between 1 and 512 and ("inventory_items"."item_instance_id" is null or octet_length("inventory_items"."item_instance_id") between 1 and 512)),
	CONSTRAINT "inventory_items_location_check" CHECK (("inventory_items"."bag_slot" is null) <> ("inventory_items"."equipment_slot" is null)),
	CONSTRAINT "inventory_items_bag_slot_check" CHECK ("inventory_items"."bag_slot" is null or "inventory_items"."bag_slot" between 0 and 23),
	CONSTRAINT "inventory_items_quantity_check" CHECK ("inventory_items"."quantity" between 1 and 99),
	CONSTRAINT "inventory_items_instance_check" CHECK ("inventory_items"."item_instance_id" is null or "inventory_items"."quantity" = 1),
	CONSTRAINT "inventory_items_equipped_instance_check" CHECK ("inventory_items"."equipment_slot" is null or "inventory_items"."item_instance_id" is not null),
	CONSTRAINT "inventory_items_metadata_check" CHECK (json_typeof("inventory_items"."metadata") = 'object')
);
--> statement-breakpoint
CREATE TABLE "play_sessions" (
	"session_epoch" text PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"character_id" text NOT NULL,
	"boot_id" text NOT NULL,
	"connection_epoch" text NOT NULL,
	"status" "play_session_status" NOT NULL,
	CONSTRAINT "play_sessions_character_epoch_unique" UNIQUE("character_id","session_epoch"),
	CONSTRAINT "play_sessions_ids_check" CHECK (octet_length("play_sessions"."session_epoch") between 1 and 512 and octet_length("play_sessions"."boot_id") between 1 and 512 and octet_length("play_sessions"."connection_epoch") between 1 and 512)
);
--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_sessions" ADD CONSTRAINT "play_sessions_owner_fk" FOREIGN KEY ("account_id","character_id") REFERENCES "public"."characters"("account_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_sessions_account_idx" ON "auth_sessions" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "auth_sessions_expiry_idx" ON "auth_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "inventory_items_character_idx" ON "inventory_items" USING btree ("character_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_items_bag_location_idx" ON "inventory_items" USING btree ("character_id","bag_slot") WHERE "inventory_items"."bag_slot" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_items_equipment_location_idx" ON "inventory_items" USING btree ("character_id","equipment_slot") WHERE "inventory_items"."equipment_slot" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "play_sessions_live_account_idx" ON "play_sessions" USING btree ("account_id") WHERE "play_sessions"."status" <> 'CLOSED';--> statement-breakpoint
CREATE UNIQUE INDEX "play_sessions_live_character_idx" ON "play_sessions" USING btree ("character_id") WHERE "play_sessions"."status" <> 'CLOSED';