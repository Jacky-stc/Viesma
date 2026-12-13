import {
  bagSlotCount,
  equipmentSlots,
  type AccountId,
  type BagItem,
  type Character,
  type CharacterAggregate,
  type CharacterEconomy,
  type CharacterId,
  type CharacterRepository,
  type EquipmentSlot,
  type Inventory,
  type ItemDefinitionId,
  type ItemInstanceId,
  type NonNegativeSafeInteger,
  type SessionEpoch,
  type SessionRepository,
} from '@viesma/domain'
import { and, eq, inArray, ne, or } from 'drizzle-orm'
import { isDeepStrictEqual } from 'node:util'
import type { Database, Transaction } from './database.ts'
import { fromBigint, isDatabaseText, isIdentifier, requireIdentifier, toBigint } from './representation.ts'
import { accounts, characters, inventoryItems, maxIdentifierBytes, playSessions } from './schema.ts'

type CharacterRow = typeof characters.$inferSelect
type ItemRow = typeof inventoryItems.$inferInsert
export type ValidateInventory = (inventory: Inventory) => boolean

function characterRecord(row: CharacterRow): Character {
  return {
    characterId: row.id as CharacterId,
    accountId: row.accountId as AccountId,
    displayName: row.displayName,
    version: fromBigint(row.version),
  }
}

export function characterProgression(row: CharacterRow): CharacterAggregate {
  return {
    characterId: row.id as CharacterId,
    version: fromBigint(row.version),
    level: row.level,
    expWithinLevel: row.expWithinLevel,
    unspentAp: row.unspentAp,
    baseAttributes: { str: fromBigint(row.str), dex: fromBigint(row.dex), int: fromBigint(row.int), luk: fromBigint(row.luk) },
  }
}

export function progressionColumns(state: CharacterAggregate) {
  return {
    version: toBigint(state.version),
    level: state.level,
    expWithinLevel: state.expWithinLevel,
    unspentAp: state.unspentAp,
    str: toBigint(state.baseAttributes.str),
    dex: toBigint(state.baseAttributes.dex),
    int: toBigint(state.baseAttributes.int),
    luk: toBigint(state.baseAttributes.luk),
  }
}

export async function lockCharacter(tx: Transaction, id: CharacterId) {
  const [row] = await tx
    .select()
    .from(characters)
    .where(eq(characters.id, requireIdentifier(id, maxIdentifierBytes)))
    .for('update')
  return row
}

export async function readEconomy(tx: Transaction, row: CharacterRow): Promise<CharacterEconomy> {
  const bag = Array.from<null, BagItem | null>({ length: bagSlotCount }, () => null)
  const equipment: Record<EquipmentSlot, Extract<BagItem, { kind: 'equipment' }> | null> = { weapon: null, armor: null, accessory: null }
  const items = await tx.select().from(inventoryItems).where(eq(inventoryItems.characterId, row.id))
  for (const item of items) {
    const fields = { itemDefinitionId: item.definitionId as ItemDefinitionId, metadata: item.metadata }
    if (item.itemInstanceId !== null) {
      const instance = {
        ...fields,
        kind: 'equipment' as const,
        itemInstanceId: item.itemInstanceId as ItemInstanceId,
        quantity: 1 as const,
      }
      if (item.bagSlot !== null) bag[item.bagSlot] = instance
      else if (item.equipmentSlot !== null) equipment[item.equipmentSlot] = instance
    } else if (item.bagSlot !== null) {
      bag[item.bagSlot] = { ...fields, kind: 'stack', quantity: item.quantity as NonNegativeSafeInteger }
    }
  }
  return { ...characterProgression(row), inventory: { bag, equipment, currency: row.currency as NonNegativeSafeInteger } }
}

export function isStorableInventory(inventory: Inventory, validateInventory: ValidateInventory): boolean {
  return (
    validateInventory(inventory) &&
    [...inventory.bag, ...Object.values(inventory.equipment)].every(
      (item) =>
        item === null ||
        (isIdentifier(item.itemDefinitionId, maxIdentifierBytes) &&
          (item.kind === 'stack' || isIdentifier(item.itemInstanceId, maxIdentifierBytes)))
    )
  )
}

export async function writeInventory(tx: Transaction, id: CharacterId, next: Inventory, current?: Inventory) {
  const bagSlots: number[] = []
  const equippedSlots: EquipmentSlot[] = []
  const inserts: ItemRow[] = []
  function insert(item: BagItem, bagSlot: number | null, equipmentSlot: EquipmentSlot | null) {
    inserts.push({
      characterId: id,
      bagSlot,
      equipmentSlot,
      definitionId: item.itemDefinitionId,
      itemInstanceId: item.kind === 'equipment' ? item.itemInstanceId : null,
      quantity: item.quantity,
      metadata: item.metadata,
    })
  }
  for (const [slot, item] of next.bag.entries()) {
    if (isDeepStrictEqual(item, current?.bag[slot] ?? null)) continue
    bagSlots.push(slot)
    if (item) insert(item, slot, null)
  }
  for (const slot of equipmentSlots) {
    const item = next.equipment[slot]
    if (isDeepStrictEqual(item, current?.equipment[slot] ?? null)) continue
    equippedSlots.push(slot)
    if (item) insert(item, null, slot)
  }
  if (current && (bagSlots.length || equippedSlots.length)) {
    await tx
      .delete(inventoryItems)
      .where(
        and(
          eq(inventoryItems.characterId, id),
          or(inArray(inventoryItems.bagSlot, bagSlots), inArray(inventoryItems.equipmentSlot, equippedSlots))
        )
      )
  }
  if (inserts.length) await tx.insert(inventoryItems).values(inserts)
}

interface CharacterIdentity {
  readonly characterId: CharacterId
  readonly accountId: AccountId
  readonly displayName: string
  readonly normalizedName: string
}

export function createPostgresCharacterRepository(db: Database, validateInventory: ValidateInventory) {
  return {
    async findCharacter(id: CharacterId) {
      const [row] = await db
        .select()
        .from(characters)
        .where(eq(characters.id, requireIdentifier(id, maxIdentifierBytes)))
      return row && characterRecord(row)
    },
    async read(id: CharacterId, owner?: AccountId) {
      return db.transaction(
        async (tx) => {
          const [row] = await tx
            .select()
            .from(characters)
            .where(
              and(
                eq(characters.id, requireIdentifier(id, maxIdentifierBytes)),
                owner === undefined ? undefined : eq(characters.accountId, owner)
              )
            )
          return row && readEconomy(tx, row)
        },
        { isolationLevel: 'repeatable read', accessMode: 'read only' }
      )
    },
    async initialize(identity: CharacterIdentity, create: () => CharacterEconomy) {
      const { characterId, accountId, displayName, normalizedName } = identity
      if (!isDatabaseText(displayName) || !isDatabaseText(normalizedName)) throw new RangeError('Invalid PostgreSQL character name')
      return db.transaction(
        async (tx) => {
          const [owner] = await tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId)).for('update')
          if (!owner) throw new Error('Missing character owner')
          const existing = await lockCharacter(tx, characterId)
          if (existing) {
            if (existing.accountId !== owner.id) throw new Error('Character belongs to a different account')
            return readEconomy(tx, existing)
          }
          const state = create()
          if (state.characterId !== characterId || state.version !== 0 || !isStorableInventory(state.inventory, validateInventory)) {
            throw new Error('Invalid initial character state')
          }
          await tx.insert(characters).values({
            id: characterId,
            accountId,
            displayName,
            normalizedName,
            ...progressionColumns(state),
            currency: state.inventory.currency,
          })
          await writeInventory(tx, characterId, state.inventory)
          return state
        },
        { isolationLevel: 'read committed' }
      )
    },
  } satisfies CharacterRepository & {
    read(id: CharacterId, owner?: AccountId): Promise<CharacterEconomy | undefined>
    initialize(identity: CharacterIdentity, create: () => CharacterEconomy): Promise<CharacterEconomy>
  }
}

export function createPostgresSessionRepository(db: Database): SessionRepository {
  return {
    async findActivePlaySession(accountId) {
      const [row] = await db
        .select()
        .from(playSessions)
        .where(and(eq(playSessions.accountId, accountId), ne(playSessions.status, 'CLOSED')))
      return (
        row && {
          accountId: row.accountId as AccountId,
          characterId: row.characterId as CharacterId,
          sessionEpoch: row.sessionEpoch as SessionEpoch,
        }
      )
    },
  }
}
