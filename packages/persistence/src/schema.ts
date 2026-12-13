import { bagSlotCount, currencyLimit, equipmentSlots, stackableItemLimit, type ItemMetadata } from '@viesma/domain'
import { maxSupportedLevel } from '@viesma/game-data'
import { sql } from 'drizzle-orm'
import {
  bigint,
  check,
  customType,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'

export const maxIdentifierBytes = 512
export const maxReceiptKeyBytes = 1024

const timestampUtc = (name: string) => timestamp(name, { withTimezone: true })
export const safeInteger = (name: string) => bigint(name, { mode: 'bigint' })
export const safeRange = (column: AnyPgColumn) => sql`${column} between 0 and ${sql.raw(String(Number.MAX_SAFE_INTEGER))}`
export const identifier = (column: AnyPgColumn, limit = maxIdentifierBytes) =>
  sql`octet_length(${column}) between 1 and ${sql.raw(String(limit))}`

// PostgreSQL json preserves escapes for the JS string values accepted by inventory policy.
const itemMetadata = customType<{ data: ItemMetadata; driverData: unknown }>({
  dataType: () => 'json',
  toDriver(value) {
    const fields = Object.entries(value).map(
      ([key, field]) => `${JSON.stringify(key)}:${Object.is(field, -0) ? '-0' : JSON.stringify(field)}`
    )
    return `{${fields.join(',')}}`
  },
  fromDriver(value) {
    return (typeof value === 'string' ? JSON.parse(value) : value) as ItemMetadata
  },
})

export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey(),
  normalizedHandle: text('normalized_handle').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestampUtc('created_at').notNull().defaultNow(),
})

export const authSessions = pgTable(
  'auth_sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    expiresAt: timestampUtc('expires_at').notNull(),
    revokedAt: timestampUtc('revoked_at'),
  },
  (t) => [index('auth_sessions_account_idx').on(t.accountId), index('auth_sessions_expiry_idx').on(t.expiresAt)]
)

export const characters = pgTable(
  'characters',
  {
    id: text('id').primaryKey(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    displayName: text('display_name').notNull(),
    normalizedName: text('normalized_name').notNull().unique(),
    level: integer('level').notNull(),
    expWithinLevel: integer('exp_within_level').notNull(),
    str: safeInteger('str').notNull(),
    dex: safeInteger('dex').notNull(),
    int: safeInteger('int').notNull(),
    luk: safeInteger('luk').notNull(),
    unspentAp: integer('unspent_ap').notNull(),
    currency: integer('currency').notNull(),
    version: safeInteger('version').notNull(),
  },
  (t) => [
    unique('characters_owner_id_unique').on(t.accountId, t.id),
    check('characters_id_check', identifier(t.id)),
    check('characters_level_check', sql`${t.level} between 1 and ${sql.raw(String(maxSupportedLevel))}`),
    check('characters_progression_check', sql`${t.expWithinLevel} >= 0 and ${t.unspentAp} >= 0`),
    check('characters_attributes_check', sql`${safeRange(t.str)} and ${safeRange(t.dex)} and ${safeRange(t.int)} and ${safeRange(t.luk)}`),
    check('characters_currency_check', sql`${t.currency} between 0 and ${sql.raw(String(currencyLimit))}`),
    check('characters_version_check', safeRange(t.version)),
  ]
)

export const playSessionStatus = pgEnum('play_session_status', ['ACTIVE', 'GRACE', 'CLOSED'])

export const playSessions = pgTable(
  'play_sessions',
  {
    sessionEpoch: text('session_epoch').primaryKey(),
    accountId: uuid('account_id').notNull(),
    characterId: text('character_id').notNull(),
    bootId: text('boot_id').notNull(),
    connectionEpoch: text('connection_epoch').notNull(),
    status: playSessionStatus('status').notNull(),
  },
  (t) => [
    foreignKey({
      name: 'play_sessions_owner_fk',
      columns: [t.accountId, t.characterId],
      foreignColumns: [characters.accountId, characters.id],
    }),
    unique('play_sessions_character_epoch_unique').on(t.characterId, t.sessionEpoch),
    uniqueIndex('play_sessions_live_account_idx')
      .on(t.accountId)
      .where(sql`${t.status} <> 'CLOSED'`),
    uniqueIndex('play_sessions_live_character_idx')
      .on(t.characterId)
      .where(sql`${t.status} <> 'CLOSED'`),
    check('play_sessions_ids_check', sql`${identifier(t.sessionEpoch)} and ${identifier(t.bootId)} and ${identifier(t.connectionEpoch)}`),
  ]
)

export const equipmentSlot = pgEnum('equipment_slot', equipmentSlots)

export const inventoryItems = pgTable(
  'inventory_items',
  {
    id: bigint('id', { mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity(),
    characterId: text('character_id')
      .notNull()
      .references(() => characters.id),
    itemInstanceId: text('item_instance_id').unique(),
    definitionId: text('definition_id').notNull(),
    quantity: integer('quantity').notNull(),
    metadata: itemMetadata('metadata').notNull(),
    bagSlot: integer('bag_slot'),
    equipmentSlot: equipmentSlot('equipment_slot'),
  },
  (t) => [
    index('inventory_items_character_idx').on(t.characterId),
    uniqueIndex('inventory_items_bag_location_idx')
      .on(t.characterId, t.bagSlot)
      .where(sql`${t.bagSlot} is not null`),
    uniqueIndex('inventory_items_equipment_location_idx')
      .on(t.characterId, t.equipmentSlot)
      .where(sql`${t.equipmentSlot} is not null`),
    check(
      'inventory_items_ids_check',
      sql`${identifier(t.definitionId)} and (${t.itemInstanceId} is null or ${identifier(t.itemInstanceId)})`
    ),
    check('inventory_items_location_check', sql`(${t.bagSlot} is null) <> (${t.equipmentSlot} is null)`),
    check('inventory_items_bag_slot_check', sql`${t.bagSlot} is null or ${t.bagSlot} between 0 and ${sql.raw(String(bagSlotCount - 1))}`),
    check('inventory_items_quantity_check', sql`${t.quantity} between 1 and ${sql.raw(String(stackableItemLimit))}`),
    check('inventory_items_instance_check', sql`${t.itemInstanceId} is null or ${t.quantity} = 1`),
    check('inventory_items_equipped_instance_check', sql`${t.equipmentSlot} is null or ${t.itemInstanceId} is not null`),
    check('inventory_items_metadata_check', sql`json_typeof(${t.metadata}) = 'object'`),
  ]
)
