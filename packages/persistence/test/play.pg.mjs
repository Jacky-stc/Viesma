import { normalizeCharacterName, PROTOCOL_VERSION } from '@viesma/protocol'
import { placePlayerAtSpawn } from '@viesma/simulation'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { expect, test, vi } from 'vitest'
import { createMapRoomClass } from '../../../apps/server/src/adapters/map-room.ts'
import { createCharacterPlay } from '../../../apps/server/src/auth/play.ts'
import { createWorldCoordinator } from '../../../apps/server/src/runtime/world-coordinator.ts'
import { startCommitResponseProxy } from '../../../tools/pg-contract-spike/commit-proxy.mjs'
import { createPostgresCharacterRepository, createPostgresPlayLeaseRepository, createPostgresSessionRepository } from '../src/index.ts'
import { account, data, database, starter, validateInventory } from './fixture.mjs'

const identity = (accountId, name) => {
  const normalized = normalizeCharacterName(name)
  return { accountId, characterId: randomUUID(), displayName: normalized.name, normalizedName: normalized.key }
}

test('normalizes Unicode names and atomically creates a starter only in a remaining account slot', async () => {
  expect(normalizeCharacterName('Ａ𐐀')).toEqual({ name: 'A𐐀', key: 'a𐐨' })
  expect(normalizeCharacterName('旅人_１２')).toEqual({ name: '旅人_12', key: '旅人_12' })
  for (const name of ['𐐀', 'A B', 'a!', '🎮A', 'a'.repeat(13), 'a\ud800', 'a\u0000']) expect(normalizeCharacterName(name)).toBeUndefined()

  const { db, connect } = await database()
  const writer = createPostgresCharacterRepository(db, validateInventory)
  const parallel = createPostgresCharacterRepository(connect(), validateInventory)
  const owner = await account(db)
  const outsider = await account(db)
  function create(repo, ownerId, name) {
    const candidate = identity(ownerId, name)
    return repo.createStarter(candidate, () => starter(candidate.characterId))
  }
  const [first, duplicate] = await Promise.all([create(writer, owner, 'Ａlpha'), create(parallel, outsider, 'alpha')])
  expect([first, duplicate].filter((value) => value === 'NAME_TAKEN')).toHaveLength(1)
  const created = typeof first === 'object' ? first : duplicate
  expect(created).toEqual(starter(created.characterId))
  expect(await writer.read(created.characterId, typeof first === 'object' ? outsider : owner)).toBeUndefined()
  const emptyOwner = await account(db)
  await create(writer, emptyOwner, 'Slot_one')
  await create(writer, emptyOwner, 'Slot_two')
  const race = await Promise.all([create(writer, emptyOwner, 'Slot_three'), create(parallel, emptyOwner, 'Slot_four')])
  expect(race.filter((value) => value === 'CHARACTER_LIMIT')).toHaveLength(1)
  expect(await writer.listOwned(emptyOwner)).toHaveLength(3)
  expect(await writer.listOwned(typeof first === 'object' ? outsider : owner)).toEqual([])

  const rejected = identity(await account(db), 'Rollback')
  await db.$client.query(`create function reject_starter() returns trigger language plpgsql as $$ begin
    raise exception 'starter fixture failure'; end; $$;
    create constraint trigger reject_starter after insert on inventory_items deferrable initially deferred
    for each row execute function reject_starter()`)
  await expect(writer.createStarter(rejected, () => starter(rejected.characterId))).rejects.toThrow()
  expect(await parallel.listOwned(rejected.accountId)).toEqual([])
  expect(await parallel.read(rejected.characterId)).toBeUndefined()
  expect((await db.$client.query('select 1 from inventory_items where character_id = $1', [rejected.characterId])).rowCount).toBe(0)
})

async function fixture(port) {
  const { db, connect } = await database()
  const owner = await account(db)
  const other = await account(db)
  const characters = createPostgresCharacterRepository(db, validateInventory)
  const lifecycle = port ? connect('recovery', port) : db
  const sessions = createPostgresSessionRepository(lifecycle)
  const leases = createPostgresPlayLeaseRepository(lifecycle)
  const peerLeases = createPostgresPlayLeaseRepository(connect())
  for (const [id, token] of [
    [owner, 'first'],
    [owner, 'second'],
    [other, 'other'],
  ])
    await sessions.createAuthSession(id, token, 600_000)
  let now = 0
  let wake
  const version = { protocolVersion: PROTOCOL_VERSION, balanceVersion: data.balanceVersion, mapContentHash: 'play-fixture' }
  const world = createWorldCoordinator(data, version.mapContentHash, {
    clock: { nowMilliseconds: () => now },
    nextId: randomUUID,
    schedule(callback) {
      wake = callback
      return () => {
        wake = undefined
      }
    },
    onBacklog() {},
  })
  const play = createCharacterPlay({ world, data, characters, leases, sessions })
  const a = await play.create(owner, 'PlayerA', 'playera')
  const b = await play.create(owner, 'PlayerB', 'playerb')
  const foreign = await play.create(other, 'Other', 'other')
  return {
    db,
    world,
    play,
    characters,
    sessions,
    leases,
    peerLeases,
    owner,
    other,
    a,
    b,
    foreign,
    version,
    step(elapsed = 34) {
      now += elapsed
      wake?.()
    },
    row: async (lease) => (await db.$client.query('select * from play_sessions where session_epoch = $1', [lease.sessionEpoch])).rows[0],
  }
}

test('serializes same-character and same-account selection across PostgreSQL connections', async () => {
  const h = await fixture()
  const lease = (characterId) => ({
    accountId: h.owner,
    characterId,
    sessionEpoch: randomUUID(),
    connectionEpoch: randomUUID(),
    bootId: h.world.bootId,
  })
  for (const alternative of [h.a, h.b]) {
    const candidates = [lease(h.a.characterId), lease(alternative.characterId)]
    const results = await Promise.all([h.leases.acquire(candidates[0]), h.peerLeases.acquire(candidates[1])])
    expect(results.sort()).toEqual(['ACQUIRED', 'SESSION_IN_USE'])
    const acquired = (await Promise.all(candidates.map((candidate) => h.leases.isLive(candidate)))).indexOf(true)
    await h.leases.update(candidates[acquired], 'GRACE', candidates[acquired].connectionEpoch)
    expect(await h.peerLeases.acquire(lease(h.b.characterId))).toBe('SESSION_IN_USE')
    await h.leases.close(candidates[acquired], candidates[acquired].connectionEpoch)
  }
  expect(await h.play.select(h.other, 'other', h.a.characterId)).toBe('CHARACTER_NOT_FOUND')
  expect(await h.play.list(h.other)).toEqual([h.foreign])
  expect(await h.play.select(h.owner, 'other', h.a.characterId)).toBe('AUTH_REQUIRED')
  const result = await h.play.select(h.owner, 'first', h.a.characterId)
  expect(await h.play.select(h.owner, 'second', h.b.characterId)).toBe('SESSION_IN_USE')
  await h.play.end('second', result.sessionEpoch)
  expect(await h.row(result)).toMatchObject({ status: 'ACTIVE' })
  await h.play.end('first', result.sessionEpoch)
  expect(await h.row(result)).toMatchObject({ status: 'CLOSED' })
  const old = { ...lease(h.a.characterId), bootId: 'previous-boot' }
  expect(await h.leases.acquire(old)).toBe('ACQUIRED')
  await h.leases.closePreviousBoots(h.world.bootId)
  expect(await h.row(old)).toMatchObject({ status: 'CLOSED' })

  const acquire = h.leases.acquire
  let uncertain
  vi.spyOn(h.leases, 'acquire').mockImplementationOnce(async (candidate) => {
    uncertain = candidate
    expect(await acquire(candidate)).toBe('ACQUIRED')
    throw new Error('fixture lost the COMMIT acknowledgment')
  })
  await expect(h.play.select(h.owner, 'first', h.a.characterId)).rejects.toThrow('fixture lost the COMMIT acknowledgment')
  await expect.poll(async () => (await h.row(uncertain)).status).toBe('CLOSED')
  const recovered = await h.play.select(h.owner, 'second', h.a.characterId)
  expect(recovered.sessionEpoch).not.toBe(uncertain.sessionEpoch)
  await h.play.end('second', recovered.sessionEpoch)
})

const peer = () => ({ connection: {}, joined: vi.fn(), offer: vi.fn(), failed: vi.fn(), close: vi.fn() })
const binding = (player) => player.joined.mock.lastCall[0]
const selected = (choice) => ({ kind: 'selected', joinTicket: choice.joinTicket })
const reconnect = (player) => ({ kind: 'reconnect', reconnectToken: binding(player).reconnectToken })

test('validates admission, consumes a ticket once and retires abandoned, expired or revoked selections', async () => {
  const h = await fixture()
  const origin = 'http://127.0.0.1:5173'
  const mode = { play: h.play, origin, sessionHash: (value) => value }
  const Room = createMapRoomClass(h.world, h.version, 15, 'village', mode)
  const room = new Room()
  const choice = await h.play.select(h.owner, 'first', h.a.characterId)
  const options = { ...h.version, joinTicket: choice.joinTicket }
  const context = (session, source = origin) => ({ headers: new globalThis.Headers({ Origin: source, Cookie: session }) })
  for (const [offer, credentials, error] of [
    [h.version, context('first'), 'MAP_ADMISSION_INVALID'],
    [options, context('first', 'http://127.0.0.1:5174'), 'MAP_ADMISSION_INVALID'],
    [options, context('second'), 'MAP_ADMISSION_INVALID'],
    [options, context('other'), 'MAP_ADMISSION_INVALID'],
    [{ ...options, characterId: h.b.characterId }, context('first'), 'MAP_ADMISSION_INVALID'],
    [{ ...options, protocolVersion: 0 }, context('first'), 'PROTOCOL_VERSION_MISMATCH'],
    [{ ...options, balanceVersion: 'different' }, context('first'), 'BALANCE_VERSION_MISMATCH'],
    [{ ...options, mapContentHash: 'different' }, context('first'), 'MAP_CONTENT_HASH_MISMATCH'],
  ])
    await expect(room.onAuth({}, offer, credentials)).rejects.toThrow(error)
  const outcomes = await Promise.allSettled([room.onAuth({}, options, context('first')), room.onAuth({}, options, context('first'))])
  expect(outcomes.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
  await expect(room.onAuth({}, options, context('first'))).rejects.toThrow('MAP_ADMISSION_INVALID')
  h.step(60_000)
  const next = await h.play.select(h.owner, 'first', h.a.characterId)
  expect(next.sessionEpoch).not.toBe(choice.sessionEpoch)
  expect(await h.row(choice)).toMatchObject({ status: 'CLOSED' })
  h.step(60_000)
  expect(await h.play.authorize(selected(next), 'first')).toBeUndefined()
  const failed = await h.play.select(h.owner, 'first', h.a.characterId)
  const proof = await h.play.authorize(selected(failed), 'first')
  const unavailable = h.world.createRoom('village')
  h.world.disposeRoom(unavailable)
  expect(h.play.join(unavailable, peer(), proof.play, proof.aggregate)).toBe(false)
  await h.play.end('first', failed.sessionEpoch)
  expect(await h.row(failed)).toMatchObject({ status: 'CLOSED' })

  const revoked = await h.play.select(h.owner, 'first', h.a.characterId)
  await h.sessions.revokeAuthSession('first')
  expect(await h.play.authorize(selected(revoked), 'first')).toBeUndefined()
  await h.play.end('first', revoked.sessionEpoch)
  const expired = await h.play.select(h.owner, 'second', h.a.characterId)
  await h.db.$client.query("update auth_sessions set expires_at = clock_timestamp() where token_hash = 'second'")
  expect(await h.play.authorize(selected(expired), 'second')).toBeUndefined()
  await h.play.end('second', expired.sessionEpoch)
  expect(await h.row(expired)).toMatchObject({ status: 'CLOSED' })
})

test('keeps one durable identity through grace, handoff and accepted runtime work, then reloads the stored aggregate', async () => {
  const h = await fixture()
  const { world, play } = h
  const id = h.a.characterId
  const village = world.createRoom('village', 'village-room')
  const forest = world.createRoom('m1', 'forest-room')
  const first = await play.select(h.owner, 'first', id)
  const proof = await play.authorize(selected(first), 'first')
  const original = peer()
  expect(play.join(village, original, proof.play, proof.aggregate)).toBe(true)
  h.step()
  expect(village.snapshot().players).toMatchObject([{ characterId: id, hp: 50, maxHp: 50 }])
  expect(village.player(id).vitals).toEqual({ hp: 50, maxHp: 50, mp: 30, maxMp: 30 })
  expect(world.inventory(village, original.connection)).toMatchObject({
    characterId: id,
    currency: 0,
    bag: [{ itemDefinitionId: 'hp_potion', quantity: 5 }, { itemDefinitionId: 'mp_potion', quantity: 3 }, ...Array(22).fill(null)],
    equipment: { weapon: { itemInstanceId: `starter:${id}` } },
  })
  world.leave(village, original.connection, true)
  await expect.poll(async () => (await h.row(first)).status).toBe('GRACE')
  expect(await play.select(h.owner, 'second', h.b.characterId)).toBe('SESSION_IN_USE')
  expect(await play.authorize(reconnect(original), 'second')).toBeUndefined()
  const resumed = peer()
  const resume = await play.authorize(reconnect(original), 'first')
  expect(world.reconnect(village, resumed, reconnect(original).reconnectToken, resume.play)).toBe(true)
  expect(world.reconnect(village, peer(), reconnect(original).reconnectToken, resume.play)).toBe(false)
  expect(binding(resumed)).toMatchObject({ characterId: id, mapEpoch: 0 })
  expect(binding(resumed).connectionEpoch).not.toBe(binding(original).connectionEpoch)

  const input = {
    protocolVersion: PROTOCOL_VERSION,
    connectionEpoch: binding(original).connectionEpoch,
    mapEpoch: 0,
    seq: 1,
    moveX: 0,
    jumpPressed: false,
    attackPressed: false,
    fireBurstPressed: false,
  }
  expect(world.receive(village, original.connection, input)).toBe(false)
  expect(world.receive(village, resumed.connection, input)).toBe(false)
  const portal = village.map.portals.find(({ id }) => id === 'p_to_m1')
  const body = village.player(id)
  village.respawn(resumed.connection, placePlayerAtSpawn(body, { x: portal.bounds.origin.x + 20, y: body.position.y }, 'right'))
  expect(world.requestPortal(village, resumed.connection, { requestId: 1, mapEpoch: 0, objectId: portal.id })).toBe(true)
  h.step()
  const { ticket } = resumed.offer.mock.lastCall[0]
  const handoff = { ...reconnect(resumed), kind: 'transfer', ticket }
  const traveler = peer()
  const permitted = await play.authorize(handoff, 'first')
  expect(world.acceptTransfer(forest, traveler, ticket, handoff.reconnectToken, permitted.play)).toBe(true)
  h.step()
  expect(village.player(id)).toBeUndefined()
  expect(forest.snapshot().players.filter(({ characterId }) => characterId === id)).toHaveLength(1)
  expect(binding(traveler)).toMatchObject({ characterId: id, mapEpoch: 1 })
  await expect.poll(async () => h.row(first)).toMatchObject({ status: 'ACTIVE', connection_epoch: binding(traveler).connectionEpoch })

  const work = world.queueInventoryGrant(id, 'accepted-grant', { itemDefinitionId: 'hp_potion', quantity: 1 })
  await h.sessions.revokeAuthSession('first')
  play.revoke('first')
  expect(world.receive(forest, traveler.connection, { ...input, ...binding(traveler) })).toBe(false)
  expect(await play.authorize(reconnect(traveler), 'first')).toBeUndefined()
  const closing = play.end('first', first.sessionEpoch)
  h.step()
  expect(await work).toBe('CONFIRMED')
  await closing
  expect(traveler.close).toHaveBeenCalledOnce()
  expect(await h.row(first)).toMatchObject({ status: 'CLOSED' })
  expect(forest.player(id)).toBeUndefined()
  const next = await play.select(h.owner, 'second', id)
  expect(next.sessionEpoch).not.toBe(first.sessionEpoch)
  const nextProof = await play.authorize(selected(next), 'second')
  const fresh = peer()
  expect(play.join(village, fresh, nextProof.play, nextProof.aggregate)).toBe(true)
  h.step()
  expect(world.inventory(village, fresh.connection).bag[0].quantity).toBe(5)
  expect(village.player(id).vitals).toMatchObject({ hp: 50, mp: 30 })
  expect(binding(fresh).connectionEpoch).not.toBe(binding(traveler).connectionEpoch)
  world.leave(village, fresh.connection, true)
  h.step(29_999)
  expect(village.player(id)).toBeDefined()
  h.step(1)
  await expect.poll(async () => (await h.row(next)).status).toBe('CLOSED')
  expect(village.player(id)).toBeUndefined()
  expect(await play.authorize(reconnect(fresh), 'second')).toBeUndefined()
})

test('fails closed during a database outage, repairs grace and retries release without another admission', async () => {
  const proxy = await startCommitResponseProxy(Number(process.env.VIESMA_TEST_DB_PORT))
  try {
    const h = await fixture(proxy.port)
    const { world, play } = h
    const village = world.createRoom('village')
    const choice = await play.select(h.owner, 'first', h.a.characterId)
    const proof = await play.authorize(selected(choice), 'first')
    const original = peer()
    expect(play.join(village, original, proof.play, proof.aggregate)).toBe(true)
    h.step()
    proxy.setAvailable(false)
    world.leave(village, original.connection, true)
    await expect(play.authorize(reconnect(original), 'first')).rejects.toThrow()
    expect(village.snapshot().players).toHaveLength(1)
    proxy.setAvailable(true)
    const next = peer()
    const resume = await play.authorize(reconnect(original), 'first')
    expect(await h.row(choice)).toMatchObject({ status: 'GRACE' })
    expect(world.reconnect(village, next, reconnect(original).reconnectToken, resume.play)).toBe(true)
    await expect.poll(() => h.row(choice)).toMatchObject({ status: 'ACTIVE', connection_epoch: binding(next).connectionEpoch })
    proxy.setAvailable(false)
    const closing = play.end('first', choice.sessionEpoch)
    h.step()
    await expect(closing).rejects.toThrow()
    expect(village.snapshot().players).toHaveLength(0)
    expect(await h.row(choice)).toMatchObject({ status: 'ACTIVE' })
    proxy.setAvailable(true)
    expect(await play.select(h.owner, 'first', h.a.characterId)).toBe('SESSION_IN_USE')
    await play.end('first', choice.sessionEpoch)
    expect(await h.row(choice)).toMatchObject({ status: 'CLOSED' })
  } finally {
    await proxy.close()
  }
})

test('invalidates pending tickets and grace credentials across boots without revoking HTTP sessions', async () => {
  const h = await fixture()
  const choice = await h.play.select(h.owner, 'first', h.a.characterId)
  const unused = await h.play.select(h.other, 'other', h.foreign.characterId)
  const proof = await h.play.authorize(selected(choice), 'first')
  const original = peer()
  const village = h.world.createRoom('village')
  expect(h.play.join(village, original, proof.play, proof.aggregate)).toBe(true)
  h.step()
  h.world.leave(village, original.connection, true)
  await expect.poll(() => h.row(choice)).toMatchObject({ status: 'GRACE' })
  const world = createWorldCoordinator(data, 'new', { clock: { nowMilliseconds: () => 0 }, nextId: randomUUID, schedule: () => () => {} })
  await h.leases.closePreviousBoots(world.bootId)
  const play = createCharacterPlay({ world, data, characters: h.characters, sessions: h.sessions, leases: h.leases })
  expect(await play.authorize(selected(unused), 'other')).toBeUndefined()
  expect(await play.authorize(reconnect(original), 'first')).toBeUndefined()
  expect(await h.row(choice)).toMatchObject({ status: 'CLOSED' })
  expect(await h.row(unused)).toMatchObject({ status: 'CLOSED' })
  const fresh = await play.select(h.owner, 'first', h.a.characterId)
  expect(fresh.sessionEpoch).not.toBe(choice.sessionEpoch)
  expect(await play.authorize(selected(fresh), 'first')).toMatchObject({ aggregate: proof.aggregate })
})
