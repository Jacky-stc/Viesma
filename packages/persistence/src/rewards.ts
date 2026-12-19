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
  PlaySession,
  RewardIntent,
  RewardReceipt,
  RewardRepository,
  WorldPoint,
} from '@viesma/domain'
import { initialEncounterRewardBalance } from '@viesma/game-data'
import { and, eq, gt, inArray, lte, ne } from 'drizzle-orm'
import { isDeepStrictEqual } from 'node:util'
import { characterProgression, lockCharacter, progressionColumns } from './characters.ts'
import type { Database, Transaction } from './database.ts'
import { economyTransaction, recoverEconomyReceipt } from './economy-commit.ts'
import { fromBigint, requireIdentifier, toBigint } from './representation.ts'
import { characters, maxIdentifierBytes, playSessions } from './schema.ts'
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

  async function recoverGroundLoot(
    session: PlaySession,
    mapId: MapId,
    destination: MapInstanceId,
    exists: (id: MapInstanceId) => boolean,
    current: () => boolean
  ) {
    const owner = session.characterId
    return economyTransaction(db, async (tx) => {
      const [lease] = await tx
        .select()
        .from(playSessions)
        .where(
          and(
            eq(playSessions.sessionEpoch, session.sessionEpoch),
            eq(playSessions.accountId, session.accountId),
            eq(playSessions.characterId, owner),
            ne(playSessions.status, 'CLOSED')
          )
        )
        .for('share')
      if (!lease || !current()) return undefined
      const rows = await tx
        .select({ drop: personalLoot, frozen: monsterDeaths.frozen })
        .from(personalLoot)
        .innerJoin(monsterDeaths, eq(monsterDeaths.id, personalLoot.deathId))
        .where(and(eq(personalLoot.characterId, owner), eq(personalLoot.mapId, mapId), eq(personalLoot.state, 'GROUND')))
        .orderBy(personalLoot.id)
        .for('update', { of: personalLoot })
      // Linearize the map decision once, after all contested rows are locked.
      if (!current()) return undefined
      const now = nowUtcMilliseconds()
      const move: string[] = []
      const expired: string[] = []
      const deliveries = []
      for (const { drop, frozen } of rows) {
        const record = groundRecord(drop)
        if (record.expiresAtUtcMilliseconds <= now) {
          expired.push(drop.id)
          continue
        }
        if (record.mapInstanceId !== destination) {
          if (exists(record.mapInstanceId)) continue
          move.push(drop.id)
        }
        const roll = frozen.intent.recipients.find((r) => r.characterId === owner)?.groundLoot.find((g) => g.lootId === record.lootId)
        if (!roll || roll.ownerCharacterId !== owner || roll.mapId !== mapId) throw new Error('Invalid frozen personal grant')
        deliveries.push({
          grant: { ...roll, state: 'committed' as const, expiresAtUtcMilliseconds: record.expiresAtUtcMilliseconds },
          position: record.position,
          mapInstanceId: destination,
          status: 'GROUND' as const,
        })
      }
      if (move.length) await tx.update(personalLoot).set({ deliveryInstanceId: destination }).where(inArray(personalLoot.id, move))
      if (expired.length) await tx.update(personalLoot).set({ state: 'EXPIRED' }).where(inArray(personalLoot.id, expired))
      return deliveries
    })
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
    checkIdentity(death, frozen)
    return receipt(tx, death)
  }

  function checkIdentity(death: typeof monsterDeaths.$inferSelect, frozen: FrozenDeath) {
    if (
      !isDeepStrictEqual(death.frozen.intent, frozen.intent) ||
      !isDeepStrictEqual(death.frozen.contributionSnapshot, frozen.contributionSnapshot)
    )
      throw new RewardIdentityConflict()
  }

  async function settlement(reader: Database | Transaction, frozen: FrozenDeath) {
    const death = await findDeath(reader, frozen.intent.deathId)
    if (!death) return
    checkIdentity(death, frozen)
    const rows = await reader.select().from(personalLoot).where(eq(personalLoot.deathId, death.id))
    return {
      ...(await receipt(reader, death)),
      progressions: death.frozen.progressions ?? [],
      loot: rows.map(groundRecord),
    }
  }

  function lockIds(frozen: FrozenDeath): readonly CharacterId[] {
    const recipients = frozen.intent.recipients.map(({ characterId }) => characterId)
    if (recipients.length) return recipients
    // A lethal hit still has a durable contributor when nobody qualifies for a grant.
    const first = frozen.contributionSnapshot?.groups
      .flatMap((group) => (group as { contributions?: { characterId: CharacterId }[] }).contributions ?? [])
      .map(({ characterId }) => characterId)
      .sort()[0]
    return first ? [first] : []
  }

  return {
    findSettlement(input: RewardIntent, contributionSnapshot?: FrozenDeath['contributionSnapshot']) {
      return settlement(db, frozenDeath(input, contributionSnapshot))
    },
    recoverSettlement(input: RewardIntent, contributionSnapshot?: FrozenDeath['contributionSnapshot']) {
      const frozen = frozenDeath(input, contributionSnapshot)
      return recoverEconomyReceipt(db, lockIds(frozen), (reader) => settlement(reader, frozen))
    },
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
      return economyTransaction(db, async (tx) => {
        const previous = await findDeath(tx, deathId)
        if (previous) return replay(tx, previous, frozen)

        if (!recipients.length) for (const id of lockIds(frozen)) await lockCharacter(tx, id)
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
          .values({
            id: deathId,
            balanceVersion,
            committedAt: toBigint(committedAt),
            frozen: {
              ...frozen,
              progressions: progressions.map(({ current, next }) => ({
                characterId: current.characterId,
                before: { level: current.level, expWithinLevel: current.expWithinLevel, version: current.version },
                after: { level: next.level, expWithinLevel: next.expWithinLevel, version: next.version },
              })),
            },
          })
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
      })
    },
    recoverGroundLoot,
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
    findSettlement(input: RewardIntent, snapshot?: FrozenDeath['contributionSnapshot']): ReturnType<typeof settlement>
    recoverSettlement(input: RewardIntent, snapshot?: FrozenDeath['contributionSnapshot']): ReturnType<typeof settlement>
    recoverGroundLoot: typeof recoverGroundLoot
    listGroundLoot(owner: CharacterId, now: number): Promise<readonly ReturnType<typeof groundRecord>[]>
    expireGroundLoot(now: number): Promise<void>
  }
}
