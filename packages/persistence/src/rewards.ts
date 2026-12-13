import type {
  CharacterAggregate,
  CharacterId,
  DeathId,
  GroundLootGrant,
  ItemDefinitionId,
  LootEntryId,
  LootId,
  MapId,
  MapInstanceId,
  NonNegativeSafeInteger,
  RewardIntent,
  RewardReceipt,
  RewardRepository,
  WorldPoint,
} from '@viesma/domain'
import { initialEncounterRewardBalance } from '@viesma/game-data'
import { and, eq, gt, lte } from 'drizzle-orm'
import { isDeepStrictEqual } from 'node:util'
import { characterProgression, lockCharacter, progressionColumns } from './characters.ts'
import type { Database, Transaction } from './database.ts'
import { fromBigint, requireIdentifier, toBigint } from './representation.ts'
import { characters, maxIdentifierBytes } from './schema.ts'
import { monsterDeaths, personalLoot, rewardGrants, type FrozenDeath } from './settlement-schema.ts'

type PendingLoot = Extract<GroundLootGrant, { state: 'pending' }>
type GroundRow = typeof personalLoot.$inferSelect

interface RewardPolicies {
  readonly grantExperience: (current: CharacterAggregate, exp: number) => CharacterAggregate
  readonly placeLoot: (mapId: MapId, deathPosition: WorldPoint) => WorldPoint
  readonly nowUtcMilliseconds?: () => number
}

interface CommittedReward extends RewardReceipt {
  readonly committedAtUtcMilliseconds: NonNegativeSafeInteger
}

class RewardIdentityConflict extends Error {
  readonly code = 'REWARD_IDENTITY_CONFLICT'
  constructor() {
    super('The death identity already belongs to a different reward intent')
  }
}

function compareIds(left: string, right: string): number {
  return left < right ? -1 : Number(left > right)
}

function frozenDeath(intent: RewardIntent, contributionSnapshot?: FrozenDeath['contributionSnapshot']): FrozenDeath {
  const recipients = intent.recipients
    .map((recipient) => ({
      ...recipient,
      groundLoot: [...recipient.groundLoot].sort((a, b) => compareIds(a.tableEntryId, b.tableEntryId)),
    }))
    .sort((a, b) => compareIds(a.characterId, b.characterId))
  const json = JSON.stringify(
    { intent: { ...intent, recipients }, contributionSnapshot: contributionSnapshot ?? null },
    (_key, value: unknown) => {
      if (
        value === undefined ||
        (typeof value === 'number' && !Number.isFinite(value)) ||
        typeof value === 'function' ||
        typeof value === 'symbol'
      ) {
        throw new TypeError('Frozen reward must have JSON values')
      }
      return value
    }
  )
  return JSON.parse(json) as FrozenDeath
}

function lootRow(grant: PendingLoot, position: WorldPoint, expiresAt: bigint): typeof personalLoot.$inferInsert {
  const { content, placement } = grant
  return {
    id: requireIdentifier(grant.lootId, maxIdentifierBytes),
    deathId: grant.deathId,
    characterId: grant.ownerCharacterId,
    tableEntryId: requireIdentifier(grant.tableEntryId, maxIdentifierBytes),
    mapId: grant.mapId,
    deliveryInstanceId: placement.sourceMapInstanceId,
    x: position.x,
    y: position.y,
    state: 'GROUND',
    expiresAt,
    kind: content.kind,
    currencyAmount: content.kind === 'currency' ? content.amount : null,
    definitionId: content.kind === 'item' ? requireIdentifier(content.itemDefinitionId, maxIdentifierBytes) : null,
    quantity: content.kind === 'item' ? content.quantity : null,
  }
}

function groundRecord(row: GroundRow) {
  let content: GroundLootGrant['content']
  if (row.kind === 'currency' && row.currencyAmount !== null) {
    content = { kind: 'currency', amount: row.currencyAmount as NonNegativeSafeInteger }
  } else if (row.kind === 'item' && row.definitionId !== null && row.quantity !== null) {
    content = { kind: 'item', itemDefinitionId: row.definitionId as ItemDefinitionId, quantity: row.quantity as NonNegativeSafeInteger }
  } else throw new Error('Unexpected personal loot content')
  return {
    lootId: row.id as LootId,
    deathId: row.deathId as DeathId,
    ownerCharacterId: row.characterId as CharacterId,
    tableEntryId: row.tableEntryId as LootEntryId,
    mapId: row.mapId as MapId,
    mapInstanceId: row.deliveryInstanceId as MapInstanceId,
    position: { x: row.x, y: row.y },
    content,
    status: row.state,
    expiresAtUtcMilliseconds: fromBigint(row.expiresAt),
  }
}

export function createPostgresRewardRepository(
  db: Database,
  { grantExperience, placeLoot, nowUtcMilliseconds = Date.now }: RewardPolicies
) {
  async function findDeath(reader: Database | Transaction, id: DeathId) {
    const [row] = await reader
      .select()
      .from(monsterDeaths)
      .where(eq(monsterDeaths.id, requireIdentifier(id, maxIdentifierBytes)))
    return row
  }

  async function receipt(reader: Database | Transaction, death: typeof monsterDeaths.$inferSelect): Promise<CommittedReward> {
    // Death and grant rows are inserted together and remain immutable.
    const grants = await reader
      .select()
      .from(rewardGrants)
      .where(and(eq(rewardGrants.deathId, death.id), eq(rewardGrants.changed, true)))
    return {
      deathId: death.id as DeathId,
      committedAtUtcMilliseconds: fromBigint(death.committedAt),
      resultingVersions: grants
        .sort((a, b) => compareIds(a.characterId, b.characterId))
        .map((grant) => ({
          characterId: grant.characterId as CharacterId,
          version: fromBigint(grant.resultingVersion),
        })),
    }
  }

  async function replay(tx: Transaction, death: typeof monsterDeaths.$inferSelect, frozen: FrozenDeath) {
    if (!isDeepStrictEqual(death.frozen, frozen)) throw new RewardIdentityConflict()
    return receipt(tx, death)
  }

  return {
    async findCommittedReward(id: DeathId) {
      const death = await findDeath(db, id)
      return death && receipt(db, death)
    },
    async commitReward(input: RewardIntent, contributionSnapshot?: FrozenDeath['contributionSnapshot']) {
      const frozen = frozenDeath(input, contributionSnapshot)
      const { deathId, balanceVersion, mapId, mapInstanceId, recipients } = frozen.intent
      requireIdentifier(deathId, maxIdentifierBytes)
      requireIdentifier(balanceVersion, maxIdentifierBytes)
      requireIdentifier(mapId, maxIdentifierBytes)
      requireIdentifier(mapInstanceId, maxIdentifierBytes)
      return db.transaction(
        async (tx) => {
          const previous = await findDeath(tx, deathId)
          if (previous) return replay(tx, previous, frozen)

          const progressions = []
          const drops = []
          for (const { characterId, exp, groundLoot } of recipients) {
            const row = await lockCharacter(tx, characterId)
            if (!row) throw new Error('Missing frozen reward recipient')
            const current = characterProgression(row)
            const next = grantExperience(current, exp)
            if (next.characterId !== characterId || next.version !== current.version + Number(next !== current)) {
              throw new Error('Invalid staged reward progression')
            }
            progressions.push({ current, next, exp: toBigint(exp) })
            for (const grant of groundLoot) {
              if (
                grant.deathId !== deathId ||
                grant.ownerCharacterId !== characterId ||
                grant.balanceVersion !== balanceVersion ||
                grant.mapId !== mapId ||
                grant.placement.sourceMapInstanceId !== mapInstanceId ||
                grant.state !== 'pending'
              ) {
                throw new Error('Invalid frozen ground loot grant')
              }
              drops.push(grant)
            }
          }

          const committedAt = nowUtcMilliseconds()
          const expiresAt = toBigint(committedAt + initialEncounterRewardBalance.groundLootLifetimeMilliseconds)
          const [death] = await tx
            .insert(monsterDeaths)
            .values({ id: deathId, balanceVersion, frozen, committedAt: toBigint(committedAt) })
            .onConflictDoNothing({ target: monsterDeaths.id })
            .returning()
          if (!death) {
            const winner = await findDeath(tx, deathId)
            if (!winner) throw new Error('Missing winning reward receipt')
            return replay(tx, winner, frozen)
          }

          for (const { current, next } of progressions) {
            if (next !== current) await tx.update(characters).set(progressionColumns(next)).where(eq(characters.id, current.characterId))
          }
          if (progressions.length)
            await tx.insert(rewardGrants).values(
              progressions.map(({ current, next, exp }) => ({
                deathId,
                characterId: current.characterId,
                groupPool: exp,
                exp,
                changed: next !== current,
                resultingVersion: toBigint(next.version),
              }))
            )
          if (drops.length)
            await tx
              .insert(personalLoot)
              .values(drops.map((grant) => lootRow(grant, placeLoot(mapId, grant.placement.deathPosition), expiresAt)))
          return receipt(tx, death)
        },
        { isolationLevel: 'read committed' }
      )
    },
    async listGroundLoot(owner: CharacterId, now: number) {
      const rows = await db
        .select()
        .from(personalLoot)
        .where(
          and(
            eq(personalLoot.characterId, requireIdentifier(owner, maxIdentifierBytes)),
            eq(personalLoot.state, 'GROUND'),
            gt(personalLoot.expiresAt, toBigint(now))
          )
        )
      return rows.map(groundRecord)
    },
    async expireGroundLoot(now: number) {
      await db
        .update(personalLoot)
        .set({ state: 'EXPIRED' })
        .where(and(eq(personalLoot.state, 'GROUND'), lte(personalLoot.expiresAt, toBigint(now))))
    },
  } satisfies RewardRepository & {
    listGroundLoot(owner: CharacterId, now: number): Promise<readonly ReturnType<typeof groundRecord>[]>
    expireGroundLoot(now: number): Promise<void>
  }
}
