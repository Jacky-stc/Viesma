import { initialEncounterRewardBalance } from '@viesma/game-data'
import { allocateSoloExperience, grantExperience } from '@viesma/simulation'
import { expect, test } from 'vitest'
import { makeCharacterRequest } from '../../../apps/server/src/runtime/character-coordinator.ts'
import { rollSoloPersonalLoot, soloRewardRecipients } from '../../../apps/server/src/runtime/personal-loot.ts'
import { createRewardFixture } from '../../../apps/server/test/reward-fixture.mjs'
import { createPostgresInventoryRepository, createPostgresRewardRepository } from '../src/index.ts'
import { character, data, database, starter, validateInventory } from './fixture.mjs'

function solo(characterId, effectiveDamage) {
  return {
    groupKey: `solo:${characterId}`,
    effectiveDamage,
    eligibleCharacterIds: [characterId],
    contributions: [{ characterId, effectiveDamage, lastDamageTick: 1, lockedGroup: { kind: 'solo' } }],
  }
}

test('settles a non-party death atomically for all recipients and replays original independent drops and expiry', async () => {
  const { db, connect } = await database()
  let now = 120000
  const initialTime = now
  const source = {
    balanceVersion: data.balanceVersion,
    claim: {
      deathId: 'shared-death',
      monsterId: 'monster',
      encounterId: 'encounter',
      generation: 1,
      mapId: 'm1',
      mapInstanceId: 'instance',
      spawnId: 'spawn_slime_1',
      lethalAttackId: 'hit',
      tick: 1,
      position: { x: 321, y: 123 },
    },
    groups: [solo('alpha', 1000), solo('beta', 1)],
  }
  const baseExperience = () => 100
  const randomForEntry = (_death, owner, entry) => (bound) => (bound === 10000 || owner === 'alpha' || entry !== 'currency' ? 0 : bound - 1)
  const fixture = createRewardFixture(data, { baseExperience, randomForEntry, nowUtcMilliseconds: () => now })
  const rows = []
  for (const owner of ['alpha', 'beta']) {
    fixture.characters.open(owner)
    rows.push(await character(db, owner))
  }
  const policies = {
    grantExperience: (current, exp) => grantExperience(current, exp, data.progression),
    placeLoot: fixture.ground.place,
    nowUtcMilliseconds: () => now,
  }
  const rewards = createPostgresRewardRepository(db, policies)
  const peer = createPostgresRewardRepository(connect(), policies)
  const expected = fixture.reward.commitReward(source)
  const exp = new Map(allocateSoloExperience(baseExperience(), source.groups).map(({ characterId, exp }) => [characterId, exp]))
  const rolled = rollSoloPersonalLoot(source, data, randomForEntry)
  const intent = {
    deathId: source.claim.deathId,
    balanceVersion: source.balanceVersion,
    mapId: source.claim.mapId,
    mapInstanceId: source.claim.mapInstanceId,
    recipients: soloRewardRecipients(source.groups).map((characterId) => ({
      characterId,
      exp: exp.get(characterId) ?? 0,
      groundLoot: rolled.filter((grant) => grant.ownerCharacterId === characterId),
    })),
  }
  const snapshot = { claim: source.claim, groups: source.groups }

  await db.$client.query(`create function fail_death_commit() returns trigger language plpgsql as $$ begin
    raise check_violation using message = 'fixture rejected reward settlement'; end $$;
    create constraint trigger fail_death_commit after insert on personal_loot deferrable initially deferred
    for each row execute function fail_death_commit();`)
  await expect(rewards.commitReward(intent, snapshot)).rejects.toMatchObject({ cause: { code: '23514' } })
  expect(await peer.findCommittedReward(intent.deathId)).toBeUndefined()
  expect(await rows[0].characters.read('alpha')).toEqual(starter('alpha'))
  expect(await peer.listGroundLoot('beta', now)).toEqual([])
  await db.$client.query('drop trigger fail_death_commit on personal_loot')

  const committed = await Promise.all([rewards.commitReward(intent, snapshot), peer.commitReward(intent, snapshot)])
  expect(committed[0]).toEqual(committed[1])
  expect(committed[0]).toEqual({
    deathId: intent.deathId,
    committedAtUtcMilliseconds: initialTime,
    resultingVersions: expected.resultingVersions,
  })
  for (const { characters, identity } of rows) {
    expect(await characters.read(identity.characterId, identity.accountId)).toEqual(fixture.characters.read(identity.characterId))
    const stored = (await rewards.listGroundLoot(identity.characterId, now)).sort((a, b) => a.tableEntryId.localeCompare(b.tableEntryId))
    const original = expected.grants.filter(({ ownerCharacterId }) => ownerCharacterId === identity.characterId)
    expect(stored).toEqual(
      original.map(({ lootId, deathId, ownerCharacterId, tableEntryId, content, expiresAtUtcMilliseconds, mapId }) => ({
        lootId,
        deathId,
        ownerCharacterId,
        tableEntryId,
        content,
        expiresAtUtcMilliseconds,
        position: expected.position,
        mapId,
        mapInstanceId: intent.mapInstanceId,
        status: 'GROUND',
      }))
    )
  }
  const [alpha, beta] = await Promise.all([rewards.listGroundLoot('alpha', now), rewards.listGroundLoot('beta', now)])
  expect(alpha.find(({ content }) => content.kind === 'currency').content).not.toEqual(
    beta.find(({ content }) => content.kind === 'currency').content
  )
  expect(await rewards.listGroundLoot('unrelated', now)).toEqual([])
  const { rows: grants } = await db.$client.query(
    'select character_id, group_pool, exp, resulting_version from reward_grants order by character_id'
  )
  expect(grants).toEqual([
    { character_id: 'alpha', group_pool: '100', exp: '100', resulting_version: '1' },
    { character_id: 'beta', group_pool: '0', exp: '0', resulting_version: '0' },
  ])
  for (const [query, code, constraint] of [
    [`insert into monster_deaths select * from monster_deaths`, '23505', 'monster_deaths_pkey'],
    [`insert into reward_grants select * from reward_grants where character_id = 'beta'`, '23505', 'reward_grants_death_recipient_pk'],
    [`update reward_grants set death_id = 'unknown-death' where character_id = 'beta'`, '23503'],
    [
      `insert into personal_loot select 'new-loot-id', death_id, character_id, table_entry_id, map_id, delivery_instance_id,
      x, y, state, expires_at, kind, currency_amount, definition_id, quantity from personal_loot where character_id = 'beta' limit 1`,
      '23505',
      'personal_loot_source_unique',
    ],
    [`update personal_loot set character_id = 'unrelated' where character_id = 'beta'`, '23503', 'personal_loot_grant_fk'],
    [`update personal_loot set quantity = 0 where kind = 'item'`, '23514', 'personal_loot_content_check'],
  ])
    await expect(db.$client.query(query)).rejects.toMatchObject({ code, ...(constraint && { constraint }) })

  now++
  expect(await peer.findCommittedReward(intent.deathId)).toEqual(committed[0])
  expect(await peer.commitReward({ ...intent, recipients: [...intent.recipients].reverse() }, snapshot)).toEqual(committed[0])
  expect(await peer.listGroundLoot('alpha', now)).toEqual(alpha)
  await expect(peer.commitReward(intent, { ...snapshot, claim: { ...snapshot.claim, generation: 2 } })).rejects.toMatchObject({
    code: 'REWARD_IDENTITY_CONFLICT',
  })

  const recover = (repo, session = rows[0].session, map = 'm1', exists = () => false, current = () => true) =>
    repo.recoverGroundLoot(session, map, 'new-room', exists, current)
  expect(await recover(peer, undefined, 'village')).toEqual([])
  expect(await recover(peer, { ...rows[0].session, characterId: 'beta' })).toBeUndefined()
  expect(await recover(peer, undefined, 'm1', () => true)).toEqual([])
  expect(await recover(peer, undefined, 'm1', undefined, () => false)).toBeUndefined()
  expect(await peer.listGroundLoot('alpha', now)).toEqual(alpha)
  const [first, second] = await Promise.all([recover(peer), recover(rewards)])
  expect(first).toEqual(second)
  expect(first).toHaveLength(alpha.length)
  for (const record of alpha) {
    expect(first).toContainEqual({
      grant: expected.grants.find((g) => g.lootId === record.lootId),
      position: record.position,
      mapInstanceId: 'new-room',
      status: 'GROUND',
    })
  }
  expect(await peer.listGroundLoot('beta', now)).toEqual(beta)
  const drop = beta.find(({ content }) => content.kind === 'currency')
  const pickup = makeCharacterRequest('original-connection', 1, 0, { kind: 'pickup', lootId: drop.lootId })
  const admission = fixture.ground.inspectPickup(drop.lootId, 'beta', intent.mapInstanceId, drop.position, now)
  expect(fixture.characters.execute('beta', pickup, { pickup: admission.delivery })).toBe('CONFIRMED')
  const pickupReceipt = fixture.repository.findReceipt('beta', pickup.key)
  const candidate = fixture.characters.read('beta')
  const inventory = createPostgresInventoryRepository(db, rows[1].session, validateInventory, () => now)
  const mutation = { characterId: 'beta', expectedVersion: 0, next: candidate, receipt: pickupReceipt }
  expect((await inventory.commit(mutation, { lootId: drop.lootId, mapInstanceId: intent.mapInstanceId })).kind).toBe('committed')
  expect(await rows[1].characters.read('beta')).toEqual(candidate)
  expect((await rewards.listGroundLoot('beta', now)).some(({ lootId }) => lootId === drop.lootId)).toBe(false)
  now = initialTime + initialEncounterRewardBalance.groundLootLifetimeMilliseconds
  const [expired] = await Promise.all([recover(peer, rows[1].session), rewards.expireGroundLoot(now)])
  expect(expired).toEqual([])
  expect(await recover(peer)).toEqual([])
  expect(await rewards.listGroundLoot('alpha', now)).toEqual([])
  expect((await db.$client.query(`select state from personal_loot where id = $1`, [drop.lootId])).rows[0].state).toBe('PICKED')
  expect(await rewards.commitReward(intent, snapshot)).toEqual(committed[0])
})
