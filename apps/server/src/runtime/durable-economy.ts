import type { CharacterEconomy, CharacterMutationReceipt, LootId, MapId, MapInstanceId, PlaySession, SimulationTick } from '@viesma/domain'
import type { GameData } from '@viesma/game-data'
import {
  createPostgresCharacterRepository,
  createPostgresInventoryRepository,
  createPostgresRewardRepository,
  EconomyCommitUncertain,
  type Database,
} from '@viesma/persistence'
import { grantExperience, isValidInventory, type EncounterRewardIntent } from '@viesma/simulation'
import {
  summarizeReward,
  type CharacterAdmission,
  type CharacterRequest,
  type createCharacterCoordinator,
} from './character-coordinator.ts'
import { createEconomyQueue } from './economy-queue.ts'
import type { GroundLootStore } from './ground-loot.ts'
import { createServerLootRng } from './loot-rng.ts'
import { prepareEncounterReward, type EncounterRewardReceipt } from './memory-personal-loot.ts'
import { soloRewardRecipients, type LootRollRng } from './personal-loot.ts'

type CommandOutcome = {
  readonly code: CharacterMutationReceipt['code']
  readonly receipt?: CharacterMutationReceipt
  readonly aggregate?: CharacterEconomy
  readonly applyEffect?: boolean
}
type Projector = Pick<ReturnType<typeof createCharacterCoordinator>, 'stage' | 'project'>
const expiryIntervalMilliseconds = 1000

export function createDurableEconomy(
  db: Database,
  data: GameData,
  characters: Projector,
  ground: GroundLootStore,
  baseExperience: (mapId: MapId, spawnId: EncounterRewardIntent['claim']['spawnId']) => number,
  now: () => number,
  nowUtc: () => number,
  randomForEntry: LootRollRng = createServerLootRng()
) {
  const validate = (inventory: CharacterEconomy['inventory']) => isValidInventory(inventory, data.items)
  const aggregates = createPostgresCharacterRepository(db, validate)
  const rewards = createPostgresRewardRepository(db, {
    grantExperience: (current, exp) => grantExperience(current, exp, data.progression),
    placeLoot: ground.place,
    nowUtcMilliseconds: nowUtc,
  })
  const queue = createEconomyQueue(now)
  const picking = new Map<LootId, number>()
  let nextExpiry = 0
  let expiryPending = false

  function queueReward(intent: EncounterRewardIntent): Promise<EncounterRewardReceipt> {
    const { claim, balanceVersion } = intent
    const ids = soloRewardRecipients(intent.groups)
    // The zero-recipient fallback shares the character fence used by the repository.
    const lockIds = ids.length
      ? ids
      : intent.groups
          .flatMap(({ contributions }) => contributions.map(({ characterId }) => characterId))
          .sort()
          .slice(0, 1)
    return new Promise((resolve) => {
      let prepared: ReturnType<typeof prepareEncounterReward> | undefined
      let recovering = false
      let committed = false
      queue.enqueue(lockIds, async () => {
        const { reward, source, grants } = (prepared ??= prepareEncounterReward(intent, data, baseExperience, randomForEntry))
        const snapshot = { claim: source.claim, groups: source.groups }
        let settlement: Awaited<ReturnType<typeof rewards.findSettlement>>
        if (recovering) {
          try {
            settlement = await rewards.recoverSettlement(reward, snapshot)
          } catch (error) {
            throw new EconomyCommitUncertain(error)
          }
          recovering = false
          committed = Boolean(settlement)
        }
        if (!committed) {
          try {
            await rewards.commitReward(reward, snapshot)
            committed = true
          } catch (error) {
            recovering = error instanceof EconomyCommitUncertain
            throw error
          }
        }
        try {
          settlement ??= await rewards.findSettlement(reward, snapshot)
          if (!settlement) throw new Error('Missing committed reward')
          const states = await Promise.all(ids.map((id) => aggregates.read(id)))
          const { committedAtUtcMilliseconds, resultingVersions, progressions, loot } = settlement
          const records = new Map(loot.map((drop) => [drop.lootId, drop]))
          const committedGrants = grants.map((grant) => {
            const record = records.get(grant.lootId)
            if (!record) throw new Error('Missing committed personal loot')
            return { ...grant, state: 'committed' as const, expiresAtUtcMilliseconds: record.expiresAtUtcMilliseconds }
          })
          const position = loot[0]?.position
          const receipt = {
            deathId: claim.deathId,
            monsterId: claim.monsterId,
            generation: claim.generation,
            encounterId: claim.encounterId,
            balanceVersion,
            resultingVersions,
            committedAtUtcMilliseconds,
            position,
            recipients: progressions.map(({ characterId, before, after }) => summarizeReward(data, characterId, before, after)),
            grants: committedGrants,
          }
          return () => {
            for (const state of states) if (state) characters.project(state)
            ground
              .prepareDelivery(
                committedGrants.filter(({ lootId }) => records.get(lootId)?.status === 'GROUND'),
                claim.mapId,
                claim.mapInstanceId,
                nowUtc(),
                position
              )
              .publish()
            resolve(receipt)
          }
        } catch (error) {
          throw new EconomyCommitUncertain(error)
        }
      })
    })
  }

  return {
    rewardPort: { commitReward: queueReward, queueReward, releaseReceipt() {} },
    canAdmit: queue.canAdmit,

    hasPending: queue.hasPending,
    recover(
      session: PlaySession,
      map: MapId,
      instance: MapInstanceId,
      exists: (id: MapInstanceId) => boolean,
      current: () => boolean,
      ready: () => void
    ) {
      queue.enqueue([session.characterId], async () => {
        if (!current()) return () => {}
        const deliveries = await rewards.recoverGroundLoot(session, map, instance, exists, current)
        return () => {
          if (current() && deliveries) {
            ground.restore(deliveries, nowUtc())
            ready()
          }
        }
      })
    },
    enqueueCommand(
      session: PlaySession,
      request: CharacterRequest,
      admission: CharacterAdmission,
      lookupOnly: boolean,
      complete: (outcome: CommandOutcome, tick: SimulationTick) => void
    ) {
      const { characterId, accountId } = session
      const repository = createPostgresInventoryRepository(db, session, validate, nowUtc)
      const pickup = typeof admission === 'object' && 'pickup' in admission ? admission.pickup : undefined
      let recovering = false
      let outcome: CommandOutcome | undefined
      const finish = (result: CommandOutcome, tick: SimulationTick) => {
        if (pickup) {
          const count = (picking.get(pickup.grant.lootId) ?? 1) - 1
          if (count) picking.set(pickup.grant.lootId, count)
          else picking.delete(pickup.grant.lootId)
          if (result.code === 'CONFIRMED') ground.confirmPickup(pickup.grant.lootId)
        }
        if (result.aggregate) characters.project(result.aggregate)
        complete(result, tick)
      }
      const enqueued = queue.enqueueCommand(
        [characterId],
        async () => {
          if (!outcome) {
            let previous: CharacterMutationReceipt | undefined
            const wasRecovering = recovering
            if (recovering) {
              try {
                previous = await repository.recoverReceipt(request.key)
              } catch (error) {
                throw new EconomyCommitUncertain(error)
              }
              recovering = false
            } else {
              previous = await repository.findReceipt(characterId, request.key)
            }
            if (previous) {
              outcome =
                previous.fingerprint === request.fingerprint
                  ? { code: previous.code, receipt: previous, applyEffect: wasRecovering }
                  : { code: 'REQUEST_CONFLICT' }
            } else if (lookupOnly) {
              outcome = { code: 'STALE_REQUEST' }
            } else {
              const current = await aggregates.read(characterId, accountId)
              if (!current) return (tick) => finish({ code: 'UNAVAILABLE' }, tick)
              const staged = characters.stage(current, request, admission)
              const commit = async (mutation: typeof staged, withPickup: boolean) => {
                try {
                  return await repository.commit(
                    mutation,
                    withPickup && pickup ? { lootId: pickup.grant.lootId, mapInstanceId: pickup.mapInstanceId } : undefined
                  )
                } catch (error) {
                  recovering = error instanceof EconomyCommitUncertain
                  throw error
                }
              }
              let result = await commit(staged, Boolean(staged.pickup))
              if (result.kind === 'invalid_inventory' || result.kind === 'loot_expired') {
                const rejected = characters.stage(
                  current,
                  request,
                  admission,
                  result.kind === 'invalid_inventory' ? 'INVALID_ITEM' : 'LOOT_EXPIRED'
                )
                result = await commit(rejected, false)
              }
              if (result.kind === 'stale') throw Object.assign(new Error('Economy aggregate changed during staging'), { code: '40001' })
              switch (result.kind) {
                case 'committed':
                case 'replayed':
                  outcome = { code: result.receipt.code, receipt: result.receipt, applyEffect: result.kind === 'committed' }
                  break
                case 'conflict':
                  outcome = { code: 'REQUEST_CONFLICT' }
                  break
                default:
                  outcome = { code: 'UNAVAILABLE' }
              }
            }
          }
          let result = outcome
          if (outcome.receipt) {
            try {
              const aggregate = await aggregates.read(characterId, accountId)
              if (!aggregate) throw new Error('Missing committed character aggregate')
              result = { ...outcome, aggregate }
            } catch (error) {
              throw new EconomyCommitUncertain(error)
            }
          }
          return (tick) => finish(result, tick)
        },
        (tick) => finish({ code: 'BUSY' }, tick)
      )
      if (enqueued && pickup) picking.set(pickup.grant.lootId, (picking.get(pickup.grant.lootId) ?? 0) + 1)
      return enqueued
    },
    advance(tick: SimulationTick) {
      if (!expiryPending && (ground.hasActive() || queue.needsProbe()) && now() >= nextExpiry) {
        expiryPending = true
        queue.enqueue([], async () => {
          const cutoff = nowUtc()
          await rewards.expireGroundLoot(cutoff)
          return () => {
            ground.expire(
              () => cutoff,
              (id) => picking.has(id)
            )
            expiryPending = false
            nextExpiry = now() + expiryIntervalMilliseconds
          }
        })
      }
      queue.advance(tick)
    },
  }
}
