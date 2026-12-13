import {
  currencyLimit,
  stackableItemLimit,
  type CharacterAggregate,
  type CharacterCommandCode,
  type ConsumableEffect,
  type RewardIntent,
} from '@viesma/domain'
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  json,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
} from 'drizzle-orm/pg-core'
import { characters, identifier, maxReceiptKeyBytes, playSessions, safeInteger, safeRange } from './schema.ts'

export type RewardProgression = Pick<CharacterAggregate, 'level' | 'expWithinLevel' | 'version'>

export interface FrozenDeath {
  readonly progressions?: readonly {
    readonly characterId: CharacterAggregate['characterId']
    readonly before: RewardProgression
    readonly after: RewardProgression
  }[]
  readonly intent: RewardIntent
  readonly contributionSnapshot: { readonly claim: object; readonly groups: readonly object[] } | null
}

export const monsterDeaths = pgTable(
  'monster_deaths',
  {
    id: text('id').primaryKey(),
    balanceVersion: text('balance_version').notNull(),
    frozen: json('frozen').$type<FrozenDeath>().notNull(),
    committedAt: safeInteger('committed_at').notNull(),
  },
  (t) => [
    check('monster_deaths_ids_check', sql`${identifier(t.id)} and ${identifier(t.balanceVersion)}`),
    check('monster_deaths_committed_at_check', safeRange(t.committedAt)),
    check('monster_deaths_frozen_check', sql`json_typeof(${t.frozen}) = 'object'`),
  ]
)

export const rewardGrants = pgTable(
  'reward_grants',
  {
    deathId: text('death_id')
      .notNull()
      .references(() => monsterDeaths.id),
    characterId: text('character_id')
      .notNull()
      .references(() => characters.id),
    groupPool: safeInteger('group_pool').notNull(),
    exp: safeInteger('exp').notNull(),
    changed: boolean('changed').notNull(),
    resultingVersion: safeInteger('resulting_version').notNull(),
  },
  (t) => [
    primaryKey({ name: 'reward_grants_death_recipient_pk', columns: [t.deathId, t.characterId] }),
    index('reward_grants_character_idx').on(t.characterId),
    check('reward_grants_numbers_check', sql`${safeRange(t.groupPool)} and ${safeRange(t.exp)} and ${safeRange(t.resultingVersion)}`),
  ]
)

export const lootState = pgEnum('loot_state', ['GROUND', 'PICKED', 'EXPIRED'])
export const lootKind = pgEnum('loot_kind', ['currency', 'item'])

export const personalLoot = pgTable(
  'personal_loot',
  {
    id: text('id').primaryKey(),
    deathId: text('death_id').notNull(),
    characterId: text('character_id').notNull(),
    tableEntryId: text('table_entry_id').notNull(),
    mapId: text('map_id').notNull(),
    deliveryInstanceId: text('delivery_instance_id').notNull(),
    x: doublePrecision('x').notNull(),
    y: doublePrecision('y').notNull(),
    state: lootState('state').notNull(),
    expiresAt: safeInteger('expires_at').notNull(),
    kind: lootKind('kind').notNull(),
    currencyAmount: integer('currency_amount'),
    definitionId: text('definition_id'),
    quantity: integer('quantity'),
  },
  (t) => [
    foreignKey({
      name: 'personal_loot_grant_fk',
      columns: [t.deathId, t.characterId],
      foreignColumns: [rewardGrants.deathId, rewardGrants.characterId],
    }),
    unique('personal_loot_source_unique').on(t.deathId, t.characterId, t.tableEntryId),
    index('personal_loot_ground_owner_expiry_idx')
      .on(t.characterId, t.expiresAt)
      .where(sql`${t.state} = 'GROUND'`),
    index('personal_loot_ground_expiry_idx')
      .on(t.expiresAt)
      .where(sql`${t.state} = 'GROUND'`),
    check(
      'personal_loot_ids_check',
      sql`${identifier(t.id)} and ${identifier(t.tableEntryId)} and ${identifier(t.mapId)} and ${identifier(t.deliveryInstanceId)}`
    ),
    check('personal_loot_expiry_check', safeRange(t.expiresAt)),
    check(
      'personal_loot_position_check',
      sql`${t.x} > '-Infinity' and ${t.x} < 'Infinity' and ${t.y} > '-Infinity' and ${t.y} < 'Infinity'`
    ),
    check(
      'personal_loot_content_check',
      sql`(
      ${t.kind} = 'currency' and ${t.currencyAmount} is not null and ${t.currencyAmount} between 1 and ${sql.raw(String(currencyLimit))}
      and ${t.definitionId} is null and ${t.quantity} is null
    ) or (
      ${t.kind} = 'item' and ${t.currencyAmount} is null and ${t.definitionId} is not null and ${identifier(t.definitionId)}
      and ${t.quantity} is not null and ${t.quantity} between 1 and ${sql.raw(String(stackableItemLimit))}
    )`
    ),
  ]
)

export const commandReceipts = pgTable(
  'command_receipts',
  {
    characterId: text('character_id').notNull(),
    sessionEpoch: text('session_epoch').notNull(),
    requestKey: text('request_key').notNull(),
    type: text('type').notNull(),
    fingerprint: text('fingerprint').notNull(),
    resultCode: text('result_code').$type<CharacterCommandCode>().notNull(),
    effect: json('effect').$type<ConsumableEffect>(),
    changed: boolean('changed').notNull(),
    version: safeInteger('version').notNull(),
  },
  (t) => [
    primaryKey({ name: 'command_receipts_identity_pk', columns: [t.characterId, t.sessionEpoch, t.requestKey] }),
    foreignKey({
      name: 'command_receipts_lease_fk',
      columns: [t.characterId, t.sessionEpoch],
      foreignColumns: [playSessions.characterId, playSessions.sessionEpoch],
    }),
    check('command_receipts_key_check', identifier(t.requestKey, maxReceiptKeyBytes)),
    check('command_receipts_version_check', safeRange(t.version)),
    check('command_receipts_changed_check', sql`not ${t.changed} or ${t.resultCode} = 'CONFIRMED'`),
  ]
)
