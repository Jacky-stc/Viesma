import {
  isNonNegativeSafeInteger,
  type CharacterEconomy,
  type CharacterId,
  type CharacterMutation,
  type CharacterMutationReceipt,
  type CharacterMutationResult,
  type ConsumableOutcome,
  type InventoryRepository,
  type ItemInstanceId,
} from '@viesma/domain'
import type { ItemDefinition } from '@viesma/game-data'
import { equipmentInstances, isValidInventory } from '@viesma/simulation'
import type { GroundDelivery, GroundLootStore } from './ground-loot.ts'

export type { ConsumableEffect, ConsumableOutcome } from '@viesma/domain'

type MemoryReceipt = CharacterMutationReceipt & {
  readonly effectOutcome?: ConsumableOutcome
}

interface Entry {
  state: CharacterEconomy
  readonly receipts: Map<string, MemoryReceipt>
}

function freezeEconomy(state: CharacterEconomy): CharacterEconomy {
  const { inventory } = state
  for (const item of [...inventory.bag, ...Object.values(inventory.equipment)]) {
    if (item) {
      Object.freeze(item.metadata)
      Object.freeze(item)
    }
  }
  Object.freeze(inventory.bag)
  Object.freeze(inventory.equipment)
  Object.freeze(inventory)
  Object.freeze(state.baseAttributes)
  return Object.freeze(state)
}

export function createMemoryCharacterRepository(
  items: readonly ItemDefinition[],
  ground?: { readonly store: GroundLootStore; readonly nowUtcMilliseconds: () => number }
) {
  const entries = new Map<CharacterId, Entry>()
  const owners = new Map<ItemInstanceId, CharacterId>()

  function index(state: CharacterEconomy) {
    for (const { itemInstanceId } of equipmentInstances(state.inventory)) owners.set(itemInstanceId, state.characterId)
  }

  function unindex(state: CharacterEconomy) {
    for (const { itemInstanceId } of equipmentInstances(state.inventory)) owners.delete(itemInstanceId)
  }

  function hasDuplicate(state: CharacterEconomy) {
    const seen = new Set<ItemInstanceId>()
    return equipmentInstances(state.inventory).some(({ itemInstanceId }) => {
      const owner = owners.get(itemInstanceId)
      if (seen.has(itemInstanceId) || (owner !== undefined && owner !== state.characterId)) return true
      seen.add(itemInstanceId)
      return false
    })
  }

  return {
    prepareRewardProgression(candidates: readonly { readonly current: CharacterEconomy; readonly next: CharacterEconomy }[]) {
      const changes = candidates.map(({ current, next }) => {
        const entry = entries.get(current.characterId)
        if (
          !entry ||
          entry.state !== current ||
          next.characterId !== current.characterId ||
          next.inventory !== current.inventory ||
          !isNonNegativeSafeInteger(next.version) ||
          next.version !== current.version + Number(next !== current) ||
          !isNonNegativeSafeInteger(next.unspentAp) ||
          !isNonNegativeSafeInteger(next.expWithinLevel)
        )
          throw new Error('Invalid staged reward progression')
        return { entry, current, next: next === current ? current : freezeEconomy(next) }
      })
      return {
        validate() {
          for (const { entry, current } of changes) {
            if (entries.get(current.characterId) !== entry || entry.state !== current) throw new Error('Stale staged reward progression')
          }
        },
        publish() {
          for (const { entry, current, next } of changes) {
            if (current !== next) entry.state = next
          }
        },
      }
    },
    initialize(characterId: CharacterId, create: () => CharacterEconomy): CharacterEconomy {
      const existing = entries.get(characterId)
      if (existing) return existing.state
      const state = create()
      if (
        state.characterId !== characterId ||
        !isNonNegativeSafeInteger(state.version) ||
        !isValidInventory(state.inventory, items) ||
        hasDuplicate(state)
      )
        throw new Error('Invalid initial character state')
      freezeEconomy(state)
      index(state)
      entries.set(characterId, { state, receipts: new Map() })
      return state
    },
    read(characterId: CharacterId) {
      return entries.get(characterId)?.state
    },
    remove(characterId: CharacterId) {
      const state = entries.get(characterId)?.state
      if (state) unindex(state)
      entries.delete(characterId)
    },
    project(state: CharacterEconomy): boolean {
      const entry = entries.get(state.characterId)
      if (!entry || entry.state.version >= state.version) return false
      unindex(entry.state)
      index(state)
      entry.state = freezeEconomy(state)
      return true
    },
    findReceipt(characterId: CharacterId, key: string) {
      return entries.get(characterId)?.receipts.get(key)
    },
    finishConsumable(characterId: CharacterId, key: string, outcome: ConsumableOutcome): void {
      const receipts = entries.get(characterId)?.receipts
      const previous = receipts?.get(key)
      if (previous?.effect && !previous.effectOutcome) receipts?.set(key, Object.freeze({ ...previous, effectOutcome: outcome }))
    },
    commit(
      { characterId, expectedVersion, next, receipt }: CharacterMutation & { readonly receipt: MemoryReceipt },
      pickup?: GroundDelivery
    ): CharacterMutationResult {
      const entry = entries.get(characterId)
      if (!entry) return { kind: 'missing' }
      const previous = entry.receipts.get(receipt.key)
      if (previous) return previous.fingerprint === receipt.fingerprint ? { kind: 'replayed', receipt: previous } : { kind: 'conflict' }
      if (entry.state.version !== expectedVersion) return { kind: 'stale' }
      if (
        next.characterId !== characterId ||
        !isNonNegativeSafeInteger(next.version) ||
        next.version !== receipt.version ||
        receipt.changed !== (next !== entry.state) ||
        (next !== entry.state && (receipt.code !== 'CONFIRMED' || next.version !== expectedVersion + 1))
      )
        return { kind: 'stale' }

      if (
        next !== entry.state &&
        next.inventory !== entry.state.inventory &&
        (!isValidInventory(next.inventory, items) || hasDuplicate(next))
      )
        return { kind: 'invalid_inventory' }
      // 候選狀態與收據準備完成後，同一記憶體執行回合才發布。
      freezeEconomy(next)
      const committed = Object.freeze({ ...receipt })
      if (pickup && (pickup.grant.ownerCharacterId !== characterId || !receipt.changed)) return { kind: 'invalid_inventory' }
      if (pickup && (!ground || !ground.store.pick(pickup, ground.nowUtcMilliseconds()))) return { kind: 'loot_expired' }
      if (next.inventory !== entry.state.inventory) {
        unindex(entry.state)
        index(next)
      }
      entry.state = next
      entry.receipts.set(committed.key, committed)
      return { kind: 'committed', receipt: committed }
    },
  } satisfies InventoryRepository & {
    prepareRewardProgression(candidates: readonly { readonly current: CharacterEconomy; readonly next: CharacterEconomy }[]): {
      validate(): void
      publish(): void
    }
    initialize(characterId: CharacterId, create: () => CharacterEconomy): CharacterEconomy
    read(characterId: CharacterId): CharacterEconomy | undefined
    project(state: CharacterEconomy): boolean
    remove(characterId: CharacterId): void
    finishConsumable(characterId: CharacterId, key: string, outcome: ConsumableOutcome): void
  }
}

export type MemoryCharacterRepository = ReturnType<typeof createMemoryCharacterRepository>
