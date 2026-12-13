import {
  attributeNames,
  equipmentSlots,
  isNonNegativeSafeInteger,
  type Attributes,
  type CharacterAggregate,
  type CharacterCommandCode,
  type CharacterEconomy,
  type CharacterId,
  type DerivedCombatStats,
  type EquipmentOperation,
  type Inventory,
  type ItemInstanceId,
} from '@viesma/domain'
import { deriveCombatStats, villagePotionPrices, type EquipmentModifiers, type GameData } from '@viesma/game-data'
import type { GroundLootOperation, LootResultCode, PurchaseOperation } from '@viesma/protocol'
import {
  allocateAttributes,
  changeCurrency,
  changeEquipment,
  createCharacterAggregate,
  createStarterInventory,
  grantExperience,
  insertInventory,
  parseInventoryGrant,
  type InventoryGrant,
} from '@viesma/simulation'
import { createHash } from 'node:crypto'
import type { GroundDelivery } from './ground-loot.ts'
import { createMemoryCharacterRepository, type ConsumableEffect, type MemoryCharacterRepository } from './memory-character-repository.ts'

export type CharacterOperation =
  { readonly kind: 'ap'; readonly deltas: Attributes } | EquipmentOperation | GroundLootOperation | PurchaseOperation

type CharacterSideEffect = { readonly pickup: GroundDelivery } | { readonly effect: ConsumableEffect }

export type CharacterAdmission =
  boolean | { readonly code: CharacterCommandCode } | { readonly pickup: GroundDelivery } | { readonly effect: ConsumableEffect }

export interface CharacterRequest {
  readonly key: string
  readonly fingerprint: string
  readonly expectedCharacterVersion: number
  readonly operation: CharacterOperation
}

export function makeCharacterRequest(
  scope: string,
  requestId: number,
  expectedCharacterVersion: number,
  operation: CharacterOperation
): CharacterRequest {
  let payload: readonly unknown[]
  switch (operation.kind) {
    case 'ap':
      payload = attributeNames.map((name) => operation.deltas[name])
      break
    case 'purchase':
      payload = [operation.npcId, operation.itemDefinitionId, operation.quantity]
      break
    case 'pickup':
      payload = [operation.lootId]
      break
    case 'consume':
      payload = [operation.bagSlot, operation.itemDefinitionId]
      break
    case 'equip':
    case 'unequip':
      payload = [operation.slot, operation.itemInstanceId, operation.kind === 'equip' ? operation.bagSlot : null]
      break
  }
  return {
    key: JSON.stringify(['request', scope, requestId]),
    fingerprint: JSON.stringify([operation.kind, expectedCharacterVersion, payload]),
    expectedCharacterVersion,
    operation,
  }
}

export function createStarterCharacter(data: Pick<GameData, 'items'>, characterId: CharacterId): CharacterEconomy {
  return {
    ...createCharacterAggregate(characterId),
    inventory: createStarterInventory(data.items, `starter:${characterId}` as ItemInstanceId),
  }
}

export function summarizeReward(
  data: GameData,
  characterId: CharacterId,
  before: Pick<CharacterAggregate, 'level' | 'expWithinLevel'>,
  after: Pick<CharacterAggregate, 'level' | 'expWithinLevel' | 'version'>
) {
  let experience = after.expWithinLevel - before.expWithinLevel
  for (let level = before.level; level < after.level; level++) {
    const threshold = data.progression.expToNextLevel[level - 1]
    if (threshold === undefined) throw new Error('Missing reward level threshold')
    experience += threshold
  }
  return Object.freeze({ characterId, version: after.version, experience, levelsGained: after.level - before.level })
}

export function createCharacterCoordinator(
  data: GameData,
  applyStats: (characterId: CharacterId, stats: DerivedCombatStats) => void,
  repository: MemoryCharacterRepository = createMemoryCharacterRepository(data.items)
) {
  const statsByState = new WeakMap<CharacterEconomy, DerivedCombatStats>()
  const leases = new Map<CharacterId, number>()
  const onReleased = new Map<CharacterId, () => void>()
  const items = new Map(data.items.map((definition) => [definition.id, definition]))

  function derive(state: CharacterEconomy) {
    const modifiers: Partial<Record<keyof EquipmentModifiers, number>> = {}
    for (const slot of equipmentSlots) {
      const item = state.inventory.equipment[slot]
      if (!item) continue
      const definition = items.get(item.itemDefinitionId)
      if (definition?.kind !== 'equipment' || definition.slot !== slot) throw new RangeError('Invalid equipped item definition')
      for (const key of Object.keys(definition.modifiers) as (keyof EquipmentModifiers)[]) {
        modifiers[key] = (modifiers[key] ?? 0) + (definition.modifiers[key] ?? 0)
      }
    }
    return deriveCombatStats(state.level, state.baseAttributes, modifiers)
  }

  function stats(state: CharacterEconomy) {
    let current = statsByState.get(state)
    if (!current) {
      current = derive(state)
      statsByState.set(state, current)
    }
    return current
  }

  function replay(characterId: CharacterId, key: string, fingerprint: string): CharacterCommandCode | undefined {
    const receipt = repository.findReceipt(characterId, key)
    if (receipt) return receipt.fingerprint === fingerprint ? receipt.code : 'REQUEST_CONFLICT'
  }

  function commit(
    current: CharacterEconomy,
    key: string,
    fingerprint: string,
    code: CharacterCommandCode,
    next = current,
    sideEffect?: CharacterSideEffect
  ): CharacterCommandCode {
    if (!isNonNegativeSafeInteger(next.version)) return 'STALE_VERSION'
    const nextStats = next !== current ? stats(next) : undefined
    let result
    try {
      result = repository.commit(
        {
          characterId: current.characterId,
          expectedVersion: current.version,
          next,
          receipt: {
            key,
            fingerprint,
            code,
            changed: next !== current,
            version: next.version,
            ...(sideEffect && 'effect' in sideEffect && { effect: Object.freeze(sideEffect.effect) }),
          },
        },
        sideEffect && 'pickup' in sideEffect ? sideEffect.pickup : undefined
      )
    } catch (error) {
      const receipt = repository.findReceipt(current.characterId, key)
      if (!receipt || receipt.fingerprint !== fingerprint) throw error
      if (nextStats && repository.read(current.characterId)?.version === next.version) applyStats(current.characterId, nextStats)
      return receipt.code
    }
    switch (result.kind) {
      case 'committed':
        if (nextStats) applyStats(current.characterId, nextStats)
        return result.receipt.code
      case 'replayed':
        return result.receipt.code
      case 'conflict':
        return 'REQUEST_CONFLICT'
      case 'missing':
        return 'UNAVAILABLE'
      case 'stale':
        return 'STALE_VERSION'
      case 'invalid_inventory':
        return commit(current, key, fingerprint, 'INVALID_ITEM')
      case 'loot_expired':
        return commit(current, key, fingerprint, 'LOOT_EXPIRED')
    }
  }

  function withInventory(current: CharacterEconomy, inventory: Inventory): CharacterEconomy {
    return { ...current, version: (current.version + 1) as CharacterEconomy['version'], inventory }
  }

  function evaluateRequest<T>(
    current: CharacterEconomy,
    { key, fingerprint, expectedCharacterVersion, operation }: CharacterRequest,
    admission: CharacterAdmission,
    commit: (
      current: CharacterEconomy,
      key: string,
      fingerprint: string,
      code: CharacterCommandCode,
      next?: CharacterEconomy,
      sideEffect?: CharacterSideEffect
    ) => T
  ): T {
    if (admission === false) return commit(current, key, fingerprint, 'UNAVAILABLE')
    if (operation.kind === 'consume' && admission !== true && 'code' in admission) return commit(current, key, fingerprint, admission.code)
    if (current.version !== expectedCharacterVersion) return commit(current, key, fingerprint, 'STALE_VERSION')
    if (admission !== true && 'code' in admission) return commit(current, key, fingerprint, admission.code)
    if (operation.kind === 'ap') {
      const result = allocateAttributes(current, operation.deltas)
      return 'code' in result
        ? commit(current, key, fingerprint, result.code)
        : commit(
            current,
            key,
            fingerprint,
            'CONFIRMED',
            result.character === current ? current : { ...result.character, inventory: current.inventory }
          )
    }
    if (operation.kind === 'purchase') {
      const { itemDefinitionId, quantity } = operation
      const unitPrice = Object.hasOwn(villagePotionPrices, itemDefinitionId) ? villagePotionPrices[itemDefinitionId] : undefined
      const total = (unitPrice ?? 0) * quantity
      if (
        !unitPrice ||
        items.get(itemDefinitionId)?.kind !== 'consumable' ||
        !Number.isSafeInteger(quantity) ||
        quantity <= 0 ||
        !Number.isSafeInteger(total)
      )
        return commit(current, key, fingerprint, 'INVALID_ITEM')
      if (total > current.inventory.currency) return commit(current, key, fingerprint, 'INSUFFICIENT_CURRENCY')
      const packed = insertInventory(current.inventory, { itemDefinitionId, quantity }, data.items)
      if ('code' in packed) return commit(current, key, fingerprint, packed.code)
      const charged = changeCurrency(packed.inventory, -total)
      return 'code' in charged
        ? commit(current, key, fingerprint, charged.code)
        : commit(current, key, fingerprint, 'CONFIRMED', withInventory(current, charged.inventory))
    }
    if (operation.kind === 'pickup') {
      if (admission === true || !('pickup' in admission) || admission.pickup.grant.lootId !== operation.lootId)
        return commit(current, key, fingerprint, 'LOOT_UNAVAILABLE')
      const { content } = admission.pickup.grant
      const result =
        content.kind === 'currency'
          ? changeCurrency(current.inventory, content.amount)
          : insertInventory(
              current.inventory,
              {
                itemDefinitionId: content.itemDefinitionId,
                quantity: content.quantity,
                ...(items.get(content.itemDefinitionId)?.kind === 'equipment' && {
                  itemInstanceId: `loot:${createHash('sha256').update(operation.lootId).digest('base64url')}` as ItemInstanceId,
                }),
              },
              data.items
            )
      return 'code' in result
        ? commit(current, key, fingerprint, result.code)
        : commit(current, key, fingerprint, 'CONFIRMED', withInventory(current, result.inventory), admission)
    }
    if (operation.kind === 'consume') {
      if (admission === true || !('effect' in admission)) return commit(current, key, fingerprint, 'INVALID_ITEM')
      const { bagSlot, itemDefinitionId } = operation
      const source = current.inventory.bag[bagSlot]
      const definition = items.get(itemDefinitionId)
      if (definition?.kind !== 'consumable') return commit(current, key, fingerprint, 'INVALID_ITEM')
      if (source?.kind !== 'stack' || source.itemDefinitionId !== itemDefinitionId || source.quantity <= 0)
        return commit(current, key, fingerprint, 'SOURCE_CHANGED')
      const bag = [...current.inventory.bag]
      const quantity = source.quantity - 1
      bag[bagSlot] = isNonNegativeSafeInteger(quantity) && quantity > 0 ? { ...source, quantity } : null
      return commit(current, key, fingerprint, 'CONFIRMED', withInventory(current, { ...current.inventory, bag }), admission)
    }
    const result = changeEquipment(current.inventory, operation, current.level, data.items)
    return 'code' in result
      ? commit(current, key, fingerprint, result.code)
      : commit(current, key, fingerprint, 'CONFIRMED', withInventory(current, result.inventory))
  }

  function retain(characterId: CharacterId) {
    leases.set(characterId, (leases.get(characterId) ?? 0) + 1)
  }

  function release(characterId: CharacterId, completed?: () => void) {
    if (completed) onReleased.set(characterId, completed)
    const remaining = (leases.get(characterId) ?? 0) - 1
    if (remaining > 0) leases.set(characterId, remaining)
    else {
      leases.delete(characterId)
      repository.remove(characterId)
      const notify = onReleased.get(characterId)
      onReleased.delete(characterId)
      notify?.()
    }
  }

  return {
    open(characterId: CharacterId, aggregate?: CharacterEconomy) {
      const existing = repository.read(characterId)
      if (existing) return existing
      const state = repository.initialize(characterId, () => aggregate ?? createStarterCharacter(data, characterId))
      retain(characterId)
      return state
    },
    release,
    retainMutation(characterId: CharacterId) {
      retain(characterId)
      return () => release(characterId)
    },
    retainReward(recipients: readonly CharacterId[]) {
      for (const id of recipients) {
        if (!repository.read(id)) throw new Error('Missing frozen reward recipient')
      }
      for (const id of recipients) retain(id)
      return () => {
        for (const id of recipients) release(id)
      }
    },
    prepareReward(recipients: readonly { readonly characterId: CharacterId; readonly exp: number }[]) {
      const changes: { current: CharacterEconomy; next: CharacterEconomy }[] = []
      const summaries = recipients.map(({ characterId, exp }) => {
        const current = repository.read(characterId)
        if (!current) throw new Error('Missing retained reward recipient')
        const progression = grantExperience(current, exp, data.progression)
        const next = progression === current ? current : { ...progression, inventory: current.inventory }
        changes.push({ current, next })
        if (next !== current) stats(next)
        return summarizeReward(data, characterId, current, progression)
      })
      return {
        recipients: Object.freeze(summaries),
        resultingVersions: Object.freeze(
          changes.flatMap(({ current, next: { characterId, version } }) =>
            current.version === version ? [] : [Object.freeze({ characterId, version })]
          )
        ),
        ...repository.prepareRewardProgression(changes),
      }
    },
    read: repository.read,
    stats,
    replay,
    consumableEffect(characterId: CharacterId, request: CharacterRequest): ConsumableEffect | undefined {
      const receipt = repository.findReceipt(characterId, request.key)
      if (receipt?.fingerprint === request.fingerprint && !receipt.effectOutcome) return receipt.effect
    },
    consumableOutcome(characterId: CharacterId, request: CharacterRequest): LootResultCode {
      const receipt = repository.findReceipt(characterId, request.key)
      if (receipt?.fingerprint !== request.fingerprint || !receipt.effect) return 'BUSY'
      return receipt.effectOutcome ?? 'PENDING'
    },
    finishConsumable: repository.finishConsumable,
    execute(characterId: CharacterId, request: CharacterRequest, admission: CharacterAdmission): CharacterCommandCode {
      const { key, fingerprint } = request
      const previous = replay(characterId, key, fingerprint)
      if (previous) return previous
      const current = repository.read(characterId)
      if (!current) return 'UNAVAILABLE'
      return evaluateRequest(current, request, admission, commit)
    },
    stage(current: CharacterEconomy, request: CharacterRequest, admission: CharacterAdmission, rejection?: CharacterCommandCode) {
      const prepare = (
        _: CharacterEconomy,
        key: string,
        fingerprint: string,
        code: CharacterCommandCode,
        next = current,
        sideEffect?: CharacterSideEffect
      ) => ({
        characterId: current.characterId,
        expectedVersion: current.version,
        next,
        receipt: {
          key,
          fingerprint,
          code,
          changed: next !== current,
          version: next.version,
          ...(sideEffect && 'effect' in sideEffect && { effect: sideEffect.effect }),
        },
        pickup: sideEffect && 'pickup' in sideEffect ? sideEffect.pickup : undefined,
      })
      if (rejection) return prepare(current, request.key, request.fingerprint, rejection)
      const mutation = evaluateRequest(current, request, admission, prepare)
      return isNonNegativeSafeInteger(mutation.next.version)
        ? mutation
        : prepare(current, request.key, request.fingerprint, 'STALE_VERSION')
    },
    project(aggregate: CharacterEconomy) {
      if (repository.project(aggregate)) applyStats(aggregate.characterId, stats(aggregate))
    },
    insert(characterId: CharacterId, grantId: string, grant: InventoryGrant): CharacterCommandCode {
      const normalized = parseInventoryGrant(grant)
      const current = repository.read(characterId)
      if (!current) return 'UNAVAILABLE'
      if (!normalized) return 'INVALID_ITEM'
      const key = JSON.stringify(['inventory', grantId])
      const fingerprint = JSON.stringify(normalized)
      const previous = replay(characterId, key, fingerprint)
      if (previous) return previous
      const result = insertInventory(current.inventory, normalized, data.items)
      return 'code' in result
        ? commit(current, key, fingerprint, result.code)
        : commit(current, key, fingerprint, 'CONFIRMED', withInventory(current, result.inventory))
    },
  }
}
