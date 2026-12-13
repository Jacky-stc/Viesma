import {
  isNonNegativeSafeInteger,
  type CharacterId,
  type CharacterMutation,
  type CharacterMutationReceipt,
  type CharacterMutationResult,
  type InventoryRepository,
  type LootId,
  type MapInstanceId,
  type PlaySession,
} from '@viesma/domain'
import { and, eq, getTableColumns, inArray } from 'drizzle-orm'
import { isDeepStrictEqual } from 'node:util'
import {
  isStorableInventory,
  lockCharacter,
  progressionColumns,
  readEconomy,
  writeInventory,
  type ValidateInventory,
} from './characters.ts'
import type { Database, Transaction } from './database.ts'
import { economyTransaction, recoverEconomyReceipt } from './economy-commit.ts'
import { fromBigint, isDatabaseText, requireIdentifier, toBigint } from './representation.ts'
import { characters, maxIdentifierBytes, maxReceiptKeyBytes, playSessions } from './schema.ts'
import { commandReceipts, personalLoot } from './settlement-schema.ts'

interface PickupTarget {
  readonly lootId: LootId
  readonly mapInstanceId: MapInstanceId
}

function requestKey(key: string): string {
  requireIdentifier(key, maxReceiptKeyBytes)
  const parts: unknown = JSON.parse(key)
  if (Array.isArray(parts) && typeof parts[1] === 'string' && JSON.stringify(parts) === key) {
    requireIdentifier(parts[1], maxIdentifierBytes)
    if (parts[0] === 'request' && parts.length === 3 && isNonNegativeSafeInteger(parts[2])) return key
    if (parts[0] === 'inventory' && parts.length === 2) return key
  }
  throw new RangeError('Invalid canonical command receipt key')
}

function commandType(key: string, fingerprint: string): string {
  if (!isDatabaseText(fingerprint)) throw new RangeError('Invalid command fingerprint text')
  if (key.startsWith('["inventory",')) return 'inventory'
  const parts: unknown = JSON.parse(fingerprint)
  if (Array.isArray(parts) && typeof parts[0] === 'string' && parts[0]) return parts[0]
  throw new RangeError('Invalid canonical command fingerprint')
}

function isDuplicateInstance(error: unknown): boolean {
  if (!(error instanceof Error) || !error.cause || typeof error.cause !== 'object') return false
  const { cause } = error
  return (
    'code' in cause && cause.code === '23505' && 'constraint' in cause && cause.constraint === 'inventory_items_item_instance_id_unique'
  )
}

export function createPostgresInventoryRepository(
  db: Database,
  session: PlaySession,
  validateInventory: ValidateInventory,
  nowUtcMilliseconds = Date.now
) {
  requireIdentifier(session.sessionEpoch, maxIdentifierBytes)

  async function findReceiptIn(reader: Database | Transaction, key: string): Promise<CharacterMutationReceipt | undefined> {
    const [row] = await reader
      .select(getTableColumns(commandReceipts))
      .from(commandReceipts)
      .innerJoin(
        playSessions,
        and(eq(commandReceipts.characterId, playSessions.characterId), eq(commandReceipts.sessionEpoch, playSessions.sessionEpoch))
      )
      .where(
        and(
          eq(commandReceipts.characterId, session.characterId),
          eq(commandReceipts.sessionEpoch, session.sessionEpoch),
          eq(commandReceipts.requestKey, requestKey(key)),
          eq(playSessions.accountId, session.accountId)
        )
      )
    return (
      row && {
        key: row.requestKey,
        fingerprint: row.fingerprint,
        code: row.resultCode,
        changed: row.changed,
        version: fromBigint(row.version),
        ...(row.effect && { effect: row.effect }),
      }
    )
  }

  return {
    async findReceipt(characterId: CharacterId, key: string) {
      if (characterId === session.characterId) return findReceiptIn(db, key)
    },
    recoverReceipt(key: string) {
      return recoverEconomyReceipt(db, [session.characterId], (reader) => findReceiptIn(reader, key))
    },
    async commit(
      { characterId, expectedVersion, next, receipt }: CharacterMutation,
      pickup?: PickupTarget
    ): Promise<CharacterMutationResult> {
      if (characterId !== session.characterId) return { kind: 'missing' }
      try {
        return await economyTransaction(db, async (tx) => {
          const row = await lockCharacter(tx, characterId)
          if (!row || row.accountId !== session.accountId) return { kind: 'missing' }
          const previous = await findReceiptIn(tx, receipt.key)
          if (previous) return previous.fingerprint === receipt.fingerprint ? { kind: 'replayed', receipt: previous } : { kind: 'conflict' }
          const [lease] = await tx
            .select({ status: playSessions.status })
            .from(playSessions)
            .where(
              and(
                eq(playSessions.characterId, characterId),
                eq(playSessions.accountId, session.accountId),
                eq(playSessions.sessionEpoch, session.sessionEpoch),
                inArray(playSessions.status, ['ACTIVE', 'GRACE'])
              )
            )
          if (!lease) return { kind: 'missing' }
          if (
            fromBigint(row.version) !== expectedVersion ||
            next.characterId !== characterId ||
            !isNonNegativeSafeInteger(next.version) ||
            next.version !== receipt.version ||
            next.version !== expectedVersion + Number(receipt.changed) ||
            (receipt.changed && receipt.code !== 'CONFIRMED')
          )
            return { kind: 'stale' }

          const current = await readEconomy(tx, row)
          if (!receipt.changed && !isDeepStrictEqual(current, next)) return { kind: 'stale' }
          if (receipt.changed && !isStorableInventory(next.inventory, validateInventory)) return { kind: 'invalid_inventory' }
          if (pickup && !receipt.changed) return { kind: 'invalid_inventory' }
          if (pickup) {
            const [loot] = await tx
              .select()
              .from(personalLoot)
              .where(
                and(
                  eq(personalLoot.id, requireIdentifier(pickup.lootId, maxIdentifierBytes)),
                  eq(personalLoot.characterId, characterId),
                  eq(personalLoot.deliveryInstanceId, requireIdentifier(pickup.mapInstanceId, maxIdentifierBytes))
                )
              )
              .for('update')
            if (!loot || loot.state !== 'GROUND') return { kind: 'loot_expired' }
            if (loot.expiresAt <= toBigint(nowUtcMilliseconds())) return { kind: 'loot_expired' }
            await tx.update(personalLoot).set({ state: 'PICKED' }).where(eq(personalLoot.id, loot.id))
          }

          if (receipt.changed) {
            await writeInventory(tx, characterId, next.inventory, current.inventory)
            await tx
              .update(characters)
              .set({ ...progressionColumns(next), currency: next.inventory.currency })
              .where(eq(characters.id, characterId))
          }
          await tx.insert(commandReceipts).values({
            characterId,
            sessionEpoch: session.sessionEpoch,
            requestKey: receipt.key,
            type: commandType(receipt.key, receipt.fingerprint),
            fingerprint: receipt.fingerprint,
            resultCode: receipt.code,
            changed: receipt.changed,
            version: toBigint(receipt.version),
            ...(receipt.effect && { effect: receipt.effect }),
          })
          return { kind: 'committed', receipt }
        })
      } catch (error) {
        if (isDuplicateInstance(error)) return { kind: 'invalid_inventory' }
        throw error
      }
    },
  } satisfies InventoryRepository & { recoverReceipt(key: string): Promise<CharacterMutationReceipt | undefined> }
}
