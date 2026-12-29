import { currencyLimit } from '@viesma/domain'
import { createPostgresPlayLeaseRepository, createPostgresRewardRepository, createPostgresSessionRepository } from '@viesma/persistence'
import { PROTOCOL_VERSION } from '@viesma/protocol'
import { placePlayerAtSpawn, playerFeet } from '@viesma/simulation'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { setImmediate as setImmediatePromise } from 'node:timers/promises'
import { expect, test, vi } from 'vitest'
import { createCharacterPlay } from '../../../apps/server/src/auth/play.ts'
import { createWorldCoordinator } from '../../../apps/server/src/runtime/world-coordinator.ts'
import { fixtureGroundGrant } from '../../../apps/server/test/ground-loot-fixture.mjs'
import { combatPeer, entrySlime, sendCombatInput, sharedCombatData } from '../../../apps/server/test/shared-combat-fixture.mjs'
import { startCommitResponseProxy } from '../../../tools/pg-contract-spike/commit-proxy.mjs'
import { character, database, starter } from './fixture.mjs'

const order = { npcId: 'npc_guide', itemDefinitionId: 'hp_potion', quantity: 1 }
const potion = { bagSlot: 0, itemDefinitionId: 'hp_potion', kind: 'consume' }
const ap = { deltas: { str: 1, dex: 0, int: 0, luk: 0 } }

test('bounds retries of a contested character row and keeps the receipt identity reusable after rollback', async () => {
  const h = await harness()
  const owner = await h.create('alpha')
  h.shop(owner)
  let attempts = 0
  interceptQueries(h.economyDatabase, (statement, submit) => {
    if (statement.includes('from "characters"') && statement.endsWith('for update')) attempts++
    return submit()
  })
  const blocker = await h.db.$client.connect()
  try {
    await blocker.query('begin')
    await blocker.query('select id from characters where id = $1 for update', [owner.id])
    const request = h.send(owner, 1, order)
    await h.until(() => h.result(owner, 1)?.code, 'BUSY')
    expect(attempts).toBe(3)
    expect((await h.read(owner)).inventory.currency).toBe(100)
    expect((await h.db.$client.query('select * from command_receipts')).rowCount).toBe(0)
    await blocker.query('rollback')
    h.replay(owner, request)
    await h.until(() => h.result(owner, 1)?.code, 'CONFIRMED')
    expect(attempts).toBe(4)
    expect((await h.read(owner)).inventory.currency).toBe(80)
  } finally {
    blocker.release(true)
  }
})

test('observes a real PostgreSQL deadlock when external writers violate character lock order', async () => {
  const { db } = await database()
  await character(db, 'alpha')
  await character(db, 'beta')
  const left = await db.$client.connect()
  const right = await db.$client.connect()
  const lock = (client, id) => client.query('select id from characters where id = $1 for update', [id])
  try {
    await Promise.all([left, right].map((client) => client.query("begin; set local deadlock_timeout = '50ms'")))
    await Promise.all([lock(left, 'alpha'), lock(right, 'beta')])
    const compete = async (client, id) => {
      try {
        await lock(client, id)
        await client.query('commit')
        return 'COMMIT'
      } catch (error) {
        await client.query('rollback')
        return error.code
      }
    }
    expect((await Promise.all([compete(left, 'beta'), compete(right, 'alpha')])).sort()).toEqual(['40P01', 'COMMIT'])
  } finally {
    left.release(true)
    right.release(true)
  }
})

test('keeps an ambiguous receipt unresolved while a real COMMIT waits on its original transaction', async () => {
  const { db, connect } = await database()
  const player = await character(db, 'alpha')
  const client = await db.$client.connect()
  const blocker = await connect('m74-commit-blocker').$client.connect()
  const key = JSON.stringify(['request', 'connection', 1])
  try {
    await db.$client.query(
      'create function pause_commit() returns trigger language plpgsql as $$ begin perform pg_advisory_xact_lock(74001); return new; end $$; ' +
        'create constraint trigger pause_commit after insert on command_receipts deferrable initially deferred for each row execute function pause_commit()'
    )
    await blocker.query('select pg_advisory_lock(74001)')
    await client.query('begin')
    await client.query('select id from characters where id = $1 for update', [player.identity.characterId])
    await client.query(
      "insert into command_receipts (character_id, session_epoch, request_key, type, fingerprint, result_code, changed, version) values ($1, $2, $3, 'purchase', $4, 'CONFIRMED', false, 0)",
      [player.identity.characterId, player.session.sessionEpoch, key, 'fixture-fingerprint']
    )
    const committed = client.query('commit')
    try {
      await expect
        .poll(
          async () =>
            (await db.$client.query('select wait_event from pg_stat_activity where pid = $1', [client.processID])).rows[0].wait_event
        )
        .toBe('advisory')
      await expect(player.inventory.findReceipt(player.identity.characterId, key)).resolves.toBeUndefined()
      await expect(player.inventory.recoverReceipt(key)).rejects.toMatchObject({ cause: { code: '55P03' } })
    } finally {
      await blocker.query('select pg_advisory_unlock(74001)')
      await committed
    }
    await expect(player.inventory.recoverReceipt(key)).resolves.toMatchObject({ code: 'CONFIRMED', version: 0 })
  } finally {
    client.release(true)
    blocker.release(true)
  }
})

test('opens economy admission during an outage, bounds pending jobs and recovers without memory writes', async () => {
  const proxy = await startCommitResponseProxy(Number(process.env.VIESMA_TEST_DB_PORT))
  try {
    const h = await harness({ proxy })
    const owner = await h.create('alpha')
    h.shop(owner)
    proxy.setAvailable(false)
    for (let id = 1; id <= 10; id++) h.send(owner, id, order)
    expect(h.result(owner, 9)?.code).toBe('BUSY')
    expect(h.result(owner, 10)?.code).toBe('BUSY')
    h.advance(2)
    await setImmediatePromise()
    h.advance(3)
    h.send(owner, 11, order)
    await h.until(() => h.result(owner, 11)?.code, 'BUSY')
    expect((await h.read(owner)).inventory.currency).toBe(100)
    expect((await h.db.$client.query('select * from command_receipts')).rowCount).toBe(0)
    const before = h.village.snapshot().serverTick
    proxy.setAvailable(true)
    h.advance(70)
    await h.until(() => h.result(owner, 1)?.code, 'CONFIRMED')
    expect(h.village.snapshot().serverTick).toBeGreaterThan(before)
    expect(h.inventory(owner)).toMatchObject({ currency: 80, characterVersion: 1 })
    await h.until(() => h.result(owner, 8)?.code, 'STALE_VERSION')
  } finally {
    await proxy.close()
  }
})

async function harness({ proxy, runtimeData = sharedCombatData() } = {}) {
  const { db, connect } = await database()
  const economyDatabase = connect('m74-economy', proxy?.port)
  const sessions = createPostgresSessionRepository(db)
  const leases = createPostgresPlayLeaseRepository(db)
  let frame = 0
  let wake
  let nowUtc = 1000
  const world = createWorldCoordinator(runtimeData, 'runtime-economy', {
    economyDatabase,
    clock: { nowMilliseconds: () => (frame * 1000) / 30 + 0.0001 },
    nowUtcMilliseconds: () => nowUtc,
    nextId: randomUUID,
    onBacklog: vi.fn(),
    schedule(wakeWorld) {
      wake = wakeWorld
      return () => (wake = undefined)
    },
    rewardRandom: () => () => 0,
  })
  const village = world.createRoom('village')
  const forest = world.createRoom('m1')
  const createPeer = () => ({ ...combatPeer(), lootResult: vi.fn(), progression: vi.fn(), inventory: vi.fn() })
  function advance(count = 1) {
    for (let index = 0; index < count; index++) {
      frame++
      wake?.()
    }
  }
  async function until(read, value) {
    await expect
      .poll(
        async () => {
          advance()
          return read()
        },
        { interval: 10, timeout: 7500 }
      )
      .toEqual(value)
  }
  async function create(id, state = { ...starter(id, 100), unspentAp: 3 }) {
    const row = await character(db, id, { lease: false, state })
    const auth = randomUUID()
    await sessions.createAuthSession(row.identity.accountId, auth, 600_000)
    const play = createCharacterPlay({ world, data: runtimeData, characters: row.characters, leases, sessions })
    async function select() {
      const choice = await play.select(row.identity.accountId, auth, id)
      const proof = await play.authorize({ kind: 'selected', joinTicket: choice.joinTicket }, auth)
      const peer = createPeer()
      expect(play.join(village, peer, proof.play, proof.aggregate)).toBe(true)
      await until(() => world.ownerGroundLoot(village, peer.connection)?.update.kind, 'snapshot')
      return { choice, peer, room: village, lease: proof.play, row, auth, play, select, id }
    }
    return select()
  }
  function position(owner, position) {
    const body = owner.room.player(owner.id)
    const feet = playerFeet(body)
    owner.room.respawn(
      owner.peer.connection,
      placePlayerAtSpawn(
        body,
        {
          x: body.position.x + position.x - feet.x,
          y: body.position.y + position.y - feet.y,
        },
        'right'
      )
    )
  }
  function shop(owner) {
    position(owner, runtimeData.guide.npc.position)
    advance(2)
  }
  function setBody(owner, transform) {
    owner.room.respawn(owner.peer.connection, transform(owner.room.player(owner.id)))
  }
  function send(owner, requestId, operation, overrides = {}) {
    const { connectionEpoch, mapEpoch } = owner.peer.session
    const payload = {
      protocolVersion: PROTOCOL_VERSION,
      requestId,
      requestEpoch: connectionEpoch,
      connectionEpoch,
      mapEpoch,
      expectedCharacterVersion: world.inventory(owner.room, owner.peer.connection).characterVersion,
      ...operation,
      ...overrides,
    }
    const args = [owner.room, owner.peer.connection, payload]
    if ('deltas' in payload) world.requestAp(...args)
    else if ('npcId' in payload) world.requestPurchase(...args)
    else if (payload.kind === 'equip' || payload.kind === 'unequip') world.requestEquipment(...args)
    else {
      const { kind, ...lootRequest } = payload
      world.requestGroundLoot(owner.room, owner.peer.connection, lootRequest, kind)
    }
    return payload
  }
  function replay(owner, request) {
    const { connectionEpoch, mapEpoch } = owner.peer.session
    return send(owner, request.requestId, { ...request, connectionEpoch, mapEpoch })
  }
  async function travel(owner, destination = forest) {
    const portal = owner.room.map.portals.find(({ destinationMapId }) => destinationMapId === destination.map.id)
    setBody(owner, (body) => placePlayerAtSpawn(body, { ...body.position, x: portal.bounds.origin.x + 16 }, 'right'))
    expect(
      world.requestPortal(owner.room, owner.peer.connection, { requestId: 1, mapEpoch: owner.peer.session.mapEpoch, objectId: portal.id })
    ).toBe(true)
    advance()
    const offer = owner.peer.offers.at(-1)
    const proof = await owner.play.authorize({ kind: 'transfer', reconnectToken: owner.peer.session.reconnectToken }, owner.auth)
    const peer = createPeer()
    expect(world.acceptTransfer(destination, peer, offer.ticket, owner.peer.session.reconnectToken, proof.play)).toBe(true)
    advance()
    return { ...owner, peer, room: destination }
  }
  async function reconnect(owner, onGrace) {
    const { reconnectToken } = owner.peer.session
    world.leave(owner.room, owner.peer.connection, true)
    if (onGrace) await onGrace()
    const proof = await owner.play.authorize({ kind: 'reconnect', reconnectToken }, owner.auth)
    const peer = createPeer()
    expect(world.reconnect(owner.room, peer, reconnectToken, proof.play)).toBe(true)
    return { ...owner, peer }
  }
  const result = (owner, id) =>
    owner.peer.lootResult.mock.calls
      .map(([message]) => message)
      .filter(({ requestId }) => requestId === id)
      .at(-1)
  const loot = (owner) => world.ownerGroundLoot(owner.room, owner.peer.connection)?.update.loot ?? []
  async function deliver(owner, amount, label) {
    const grant = fixtureGroundGrant(owner.room, owner.id, { kind: 'currency', amount }, { label })
    const { deathId, mapId, balanceVersion } = grant
    const rewards = createPostgresRewardRepository(db, {
      grantExperience: (current) => current,
      placeLoot: (_, position) => position,
      nowUtcMilliseconds: () => nowUtc,
    })
    await rewards.commitReward({
      deathId,
      mapId,
      balanceVersion,
      mapInstanceId: owner.room.mapInstanceId,
      recipients: [{ characterId: owner.id, exp: 0, groundLoot: [{ ...grant, state: 'pending' }] }],
    })
    const [stored] = (await rewards.listGroundLoot(owner.id, nowUtc)).filter(({ lootId }) => lootId === grant.lootId)
    world.deliverCommittedGroundLoot(owner.room, [{ ...grant, expiresAtUtcMilliseconds: stored.expiresAtUtcMilliseconds }])
    return { drop: loot(owner).find(({ lootId }) => lootId === grant.lootId), rewards }
  }
  const read = (owner) => owner.row.characters.read(owner.id)
  const inventory = (owner) => world.inventory(owner.room, owner.peer.connection)
  const leaseStatus = async (owner) =>
    (await db.$client.query('select status from play_sessions where session_epoch = $1', [owner.lease.sessionEpoch])).rows[0].status
  return {
    db,
    economyDatabase,
    world,
    village,
    forest,
    advance,
    until,
    create,
    position,
    shop,
    setBody,
    send,
    replay,
    travel,
    reconnect,
    result,
    loot,
    deliver,
    read,
    inventory,
    leaseStatus,
    utc: (value) => (nowUtc = value),
  }
}

function interceptQueries(db, intercept) {
  const seen = new WeakSet()
  db.$client.on('acquire', (client) => {
    if (seen.has(client)) return
    seen.add(client)
    const query = client.query.bind(client)
    client.query = (statement, ...args) =>
      intercept(typeof statement === 'string' ? statement : statement.text, () => query(statement, ...args), client)
  })
}

function holdCommit(db) {
  const entered = Promise.withResolvers()
  const released = Promise.withResolvers()
  let armed = true
  const staged = new Set()
  interceptQueries(db, async (statement, submit, client) => {
    if (statement.startsWith('insert into "command_receipts"') || statement.startsWith('insert into "monster_deaths"')) staged.add(client)
    if (armed && statement === 'commit' && staged.delete(client)) {
      armed = false
      entered.resolve()
      await released.promise
    }
    return submit()
  })
  let isEntered = false
  void entered.promise.then(() => (isEntered = true))
  return {
    entered: () => expect.poll(() => isEntered, { timeout: 5000 }).toBe(true),
    release: released.resolve,
  }
}

test('orders accepted commands per character while another character advances, then resolves after transfer and reconnect', async () => {
  const h = await harness()
  const owner = await h.create('alpha')
  const other = await h.create('beta')
  h.shop(owner)
  h.shop(other)
  const barrier = holdCommit(h.economyDatabase)
  try {
    const purchase = h.send(owner, 1, order)
    h.advance(2)
    await barrier.entered()
    expect(h.result(owner, 1)?.code).toBe('PENDING')
    expect((await h.read(owner)).inventory.currency).toBe(100)
    h.replay(owner, purchase)
    expect(h.result(owner, 1)?.code).toBe('PENDING')
    h.replay(owner, { ...purchase, quantity: 2 })
    expect(h.result(owner, 1)?.code).toBe('REQUEST_CONFLICT')
    h.send(owner, 2, order)
    h.send(other, 1, order)
    const before = h.village.snapshot().serverTick
    await h.until(() => h.result(other, 1)?.code, 'CONFIRMED')
    expect(h.village.snapshot().serverTick).toBeGreaterThan(before)
    expect(h.inventory(owner).characterVersion).toBe(0)
    const moved = await h.travel(owner)
    const fresh = await h.reconnect(moved)
    expect(h.inventory(fresh).characterVersion).toBe(0)
    barrier.release()
    await h.until(() => h.result(fresh, 1)?.code, 'CONFIRMED')
    await h.until(() => h.result(fresh, 2)?.code, 'STALE_VERSION')
    expect(h.inventory(fresh)).toMatchObject({ currency: 80, characterVersion: 1 })
    expect(h.result(fresh, 1)).toMatchObject({ resultingVersion: 1, requestEpoch: purchase.requestEpoch })
    h.send(fresh, 3, ap)
    await h.until(() => h.world.progression(fresh.room, fresh.peer.connection)?.characterVersion, 2)
    h.replay(fresh, purchase)
    await h.until(() => h.result(fresh, 1)?.code, 'CONFIRMED')
    expect(h.inventory(fresh)).toMatchObject({ currency: 80, characterVersion: 2 })
    expect((await h.read(owner)).inventory.currency).toBe(80)
    expect(other.peer.lootResult.mock.calls.every(([result]) => result.characterId === other.id)).toBe(true)
  } finally {
    barrier.release()
  }
})

const consumableFences = ['transfer', 'death', 'new life', 'close', 'grace', 'reconnect']
test.each(consumableFences)('fences a delayed committed consumable across %s', async (fence) => {
  const h = await harness()
  let owner = await h.create('alpha')
  h.setBody(owner, (body) => ({ ...body, vitals: { ...body.vitals, hp: 7 } }))
  const barrier = holdCommit(h.economyDatabase)
  try {
    const request = h.send(owner, 1, potion)
    h.advance(2)
    await barrier.entered()
    expect(owner.room.player(owner.id).vitals.hp).toBe(7)
    expect((await h.read(owner)).inventory.bag[0].quantity).toBe(5)
    let closed
    if (fence === 'transfer') owner = await h.travel(owner)
    if (fence === 'death')
      h.setBody(owner, (body) => ({
        ...body,
        action: { kind: 'death', diedAtTick: owner.room.snapshot().serverTick },
        vitals: { ...body.vitals, hp: 0 },
      }))
    if (fence === 'new life') h.setBody(owner, (body) => ({ ...body, lifeStartedTick: body.lifeStartedTick + 1 }))
    if (fence === 'reconnect') owner = await h.reconnect(owner)
    if (fence === 'grace') {
      h.world.leave(owner.room, owner.peer.connection, true)
      await expect.poll(() => h.leaseStatus(owner)).toBe('GRACE')
      h.advance(901)
      expect(owner.room.player(owner.id)).toBeUndefined()
      closed = owner.play.end(owner.auth, owner.choice.sessionEpoch)
      expect(await owner.play.select(owner.row.identity.accountId, owner.auth, owner.id)).toBe('SESSION_IN_USE')
      expect(await h.leaseStatus(owner)).toBe('GRACE')
    }
    if (fence === 'close') {
      closed = owner.play.end(owner.auth, owner.choice.sessionEpoch)
      h.advance()
      expect(await h.leaseStatus(owner)).toBe('ACTIVE')
      expect(await owner.play.select(owner.row.identity.accountId, owner.auth, owner.id)).toBe('SESSION_IN_USE')
    }
    barrier.release()
    if (closed) {
      await h.until(() => h.leaseStatus(owner), 'CLOSED')
      await closed
      owner = await owner.select()
      h.setBody(owner, (body) => ({ ...body, vitals: { ...body.vitals, hp: 7 } }))
      h.replay(owner, request)
      await h.until(() => h.result(owner, 1)?.code, 'STALE_REQUEST')
      expect(owner.room.player(owner.id).vitals.hp).toBe(7)
    } else {
      const expected = { reconnect: 'CONFIRMED', transfer: 'CONFIRMED', death: 'CONSUMED_DEAD', 'new life': 'CONSUMED_NO_EFFECT' }[fence]
      await h.until(() => h.result(owner, 1)?.code, expected)
      const hp = owner.room.player(owner.id).vitals.hp
      expect(hp).toBe({ reconnect: 50, transfer: 50, death: 0, 'new life': 7 }[fence])
      if (fence === 'transfer' || fence === 'reconnect') h.setBody(owner, (body) => ({ ...body, vitals: { ...body.vitals, hp: 3 } }))
      h.replay(owner, request)
      await h.until(() => h.result(owner, 1)?.code, expected)
      expect(owner.room.player(owner.id).vitals.hp).toBe(fence === 'transfer' || fence === 'reconnect' ? 3 : hp)
    }
    expect((await h.read(owner)).inventory.bag[0].quantity).toBe(4)
    const receipt = await h.db.$client.query('select result_code, effect from command_receipts where type = $1', ['consume'])
    expect(receipt.rows).toMatchObject([{ result_code: 'CONFIRMED', effect: { kind: 'heal', amount: 50 } }])
  } finally {
    barrier.release()
  }
})

test('rolls back before COMMIT, releases cooldown, and retries a deadlock with the original identity', async () => {
  const h = await harness()
  const owner = await h.create('alpha')
  h.setBody(owner, (body) => ({ ...body, vitals: { ...body.vitals, hp: 7 } }))
  let fail = '23514'
  let writes = 0
  interceptQueries(h.economyDatabase, (statement, submit) => {
    if (statement.startsWith('insert into "command_receipts"')) {
      writes++
      if (fail) {
        const code = fail
        fail = undefined
        return Promise.reject(Object.assign(new Error('injected before COMMIT'), { code }))
      }
    }
    return submit()
  })
  h.send(owner, 1, potion)
  await h.until(() => h.result(owner, 1)?.code, 'BUSY')
  expect((await h.read(owner)).inventory.bag[0].quantity).toBe(5)
  expect(owner.room.player(owner.id).vitals.hp).toBe(7)
  fail = '40P01'
  h.send(owner, 2, potion)
  await h.until(() => h.result(owner, 2)?.code, 'CONFIRMED')
  expect(writes).toBe(3)
  expect((await h.read(owner)).inventory.bag[0].quantity).toBe(4)
})

test('recovers an original purchase receipt after losing the real COMMIT response', async () => {
  const proxy = await startCommitResponseProxy(Number(process.env.VIESMA_TEST_DB_PORT))
  try {
    const h = await harness({ proxy })
    const owner = await h.create('alpha')
    h.shop(owner)
    // Arm on the receipt write so preliminary aggregate reads can commit normally.
    interceptQueries(h.economyDatabase, (statement, submit) => {
      if (statement.startsWith('insert into "command_receipts"')) proxy.arm()
      return submit()
    })
    const request = h.send(owner, 1, order)
    await h.until(() => h.result(owner, 1)?.code, 'CONFIRMED')
    expect(proxy.droppedCommit).toBe(true)
    h.replay(owner, request)
    await h.until(() => h.result(owner, 1)?.code, 'CONFIRMED')
    expect(h.inventory(owner)).toMatchObject({ currency: 80, characterVersion: 1 })
    expect((await h.db.$client.query('select request_key from command_receipts')).rowCount).toBe(1)
  } finally {
    await proxy.close()
  }
})

test('settles simultaneous lethal swings once and recovers private rewards after losing COMMIT acknowledgment', async () => {
  const proxy = await startCommitResponseProxy(Number(process.env.VIESMA_TEST_DB_PORT))
  try {
    const h = await harness({ proxy })
    const owners = []
    for (const id of ['alpha', 'beta', 'delta', 'gamma']) owners.push(await h.travel(await h.create(id)))
    const observer = await h.travel(await h.create('observer'))
    h.position(observer, { x: 180, y: 896 })
    // Drain destination recovery on fixed ticks before freezing the clock at the reward COMMIT.
    await h.until(
      () => [...owners, observer].every(({ room, peer }) => h.world.ownerGroundLoot(room, peer.connection)?.update.kind === 'snapshot'),
      true
    )
    h.advance()
    expect(sendCombatInput(h.world, h.forest, owners.at(-1).peer, { attackPressed: true })).toBe(true)
    h.advance(5)
    expect(entrySlime(h.forest).hp).toBe(51)
    h.advance(18)
    const barrier = holdCommit(h.economyDatabase)
    try {
      for (const owner of [...owners].reverse()) expect(sendCombatInput(h.world, h.forest, owner.peer, { attackPressed: true })).toBe(true)
      h.advance(6)
      expect(entrySlime(h.forest).state).toBe('rewardPending')
      await barrier.entered()
      expect((await h.db.$client.query('select * from monster_deaths')).rowCount).toBe(0)
      expect(owners.flatMap(h.loot)).toEqual([])
      h.advance(5)
      expect(entrySlime(h.forest).state).toBe('rewardPending')
      proxy.arm()
      barrier.release()
      await h.until(() => entrySlime(h.forest)?.state, 'dead')
      expect(proxy.droppedCommit).toBe(true)
      const grants = (await h.db.$client.query('select character_id, exp from reward_grants order by character_id')).rows
      expect(grants.map(({ character_id }) => character_id)).toEqual(['alpha', 'beta', 'delta', 'gamma'])
      expect(grants.reduce((sum, grant) => sum + Number(grant.exp), 0)).toBe(40)
      expect((await h.db.$client.query('select * from monster_deaths')).rowCount).toBe(1)
      expect(h.loot(observer)).toEqual([])
      expect(observer.peer.progression.mock.calls.some(([message]) => message.reward)).toBe(false)
      for (const owner of owners) expect(h.loot(owner).some(({ content }) => content.kind === 'currency')).toBe(true)
      const owner = owners[0]
      const drop = h.loot(owner).find(({ content }) => content.kind === 'currency')
      h.position(owner, drop.position)
      h.advance(2)
      h.send(owner, 1, { kind: 'pickup', lootId: drop.lootId })
      await h.until(() => h.result(owner, 1)?.code, 'CONFIRMED')
      expect(h.inventory(owner).currency).toBe(100 + drop.content.amount)
      expect(h.loot(owner).some(({ lootId }) => lootId === drop.lootId)).toBe(false)
      h.utc(drop.expiresAtUtcMilliseconds)
      await h.until(async () => (await h.db.$client.query("select * from personal_loot where state = 'GROUND'")).rowCount, 0)
      expect((await h.db.$client.query('select state from personal_loot where id = $1', [drop.lootId])).rows[0].state).toBe('PICKED')
    } finally {
      barrier.release()
    }
  } finally {
    await proxy.close()
  }
})

test('serializes AP with a full-bag equipment swap and retains rejection receipts for capacity and purse cap', async () => {
  const h = await harness()
  const state = starter('alpha', currencyLimit)
  state.unspentAp = 2
  const spare = { ...state.inventory.equipment.weapon, itemInstanceId: 'spare-weapon' }
  state.inventory.bag = state.inventory.bag.map((item, index) =>
    index === 2 ? spare : { kind: 'stack', itemDefinitionId: item?.itemDefinitionId ?? 'hp_potion', metadata: {}, quantity: 99 }
  )
  const owner = await h.create('alpha', state)
  h.shop(owner)
  const equip = { kind: 'equip', slot: 'weapon', bagSlot: 2, itemInstanceId: spare.itemInstanceId }
  h.send(owner, 1, ap)
  h.send(owner, 2, equip)
  const equipResult = () => owner.peer.inventory.mock.lastCall?.[0]?.result?.code
  await h.until(equipResult, 'STALE_VERSION')
  h.send(owner, 3, equip)
  await h.until(equipResult, 'CONFIRMED')
  expect(h.inventory(owner).bag[2].itemInstanceId).toBe('starter:alpha')
  expect(h.inventory(owner).equipment.weapon.itemInstanceId).toBe(spare.itemInstanceId)
  h.send(owner, 4, order)
  await h.until(() => h.result(owner, 4)?.code, 'BAG_FULL')
  const { drop } = await h.deliver(owner, 1, 'cap')
  h.send(owner, 5, { kind: 'pickup', lootId: drop.lootId })
  await h.until(() => h.result(owner, 5)?.code, 'CURRENCY_LIMIT')
  expect(h.loot(owner).some(({ lootId }) => lootId === drop.lootId)).toBe(true)
  expect((await h.read(owner)).version).toBe(2)
})

test('makes pickup and expiry mutually exclusive while a purchase waits on the same character', async () => {
  const h = await harness()
  const owner = await h.create('alpha')
  h.shop(owner)
  const { drop, rewards } = await h.deliver(owner, 17, 'pickup-race')
  const barrier = holdCommit(h.economyDatabase)
  try {
    h.send(owner, 1, { kind: 'pickup', lootId: drop.lootId })
    h.send(owner, 2, order)
    h.advance(2)
    await barrier.entered()
    h.utc(drop.expiresAtUtcMilliseconds)
    const expiry = rewards.expireGroundLoot(drop.expiresAtUtcMilliseconds)
    const recovery = rewards.recoverGroundLoot(
      owner.lease,
      owner.room.map.id,
      'new-instance',
      () => false,
      () => true
    )
    try {
      await expect
        .poll(
          async () =>
            (
              await h.db.$client.query(
                "select count(*)::int as waiters from pg_stat_activity where wait_event_type = 'Lock' and query like 'update %personal_loot%'"
              )
            ).rows[0].waiters
        )
        .toBe(1)
      expect(h.loot(owner).some(({ lootId }) => lootId === drop.lootId)).toBe(true)
    } finally {
      barrier.release()
      await expiry
      expect(await recovery).toEqual([])
    }
    await h.until(() => h.result(owner, 1)?.code, 'CONFIRMED')
    await h.until(() => h.result(owner, 2)?.code, 'STALE_VERSION')
    expect((await h.read(owner)).inventory.currency).toBe(117)
    expect((await h.db.$client.query('select state from personal_loot where id = $1', [drop.lootId])).rows[0].state).toBe('PICKED')
    const { drop: expired } = await h.deliver(owner, 1, 'expiry-first')
    await rewards.expireGroundLoot(expired.expiresAtUtcMilliseconds)
    h.utc(expired.expiresAtUtcMilliseconds)
    h.send(owner, 3, { kind: 'pickup', lootId: expired.lootId })
    await h.until(() => h.result(owner, 3)?.code, 'LOOT_EXPIRED')
    expect((await h.db.$client.query('select state from personal_loot where id = $1', [expired.lootId])).rows[0].state).toBe('EXPIRED')
  } finally {
    barrier.release()
  }
})

test('withholds the private loot snapshot until recovery succeeds after an outage', async () => {
  const proxy = await startCommitResponseProxy(Number(process.env.VIESMA_TEST_DB_PORT))
  try {
    const h = await harness({ proxy })
    const owner = await h.create('alpha')
    const grant = fixtureGroundGrant(owner.room, owner.id, { kind: 'currency', amount: 9 }, { label: 'lost-room' })
    const rewards = createPostgresRewardRepository(h.db, {
      grantExperience: (current) => current,
      placeLoot: (_, position) => position,
      nowUtcMilliseconds: () => 1000,
    })
    await rewards.commitReward({
      deathId: grant.deathId,
      mapId: grant.mapId,
      mapInstanceId: 'old-boot',
      balanceVersion: grant.balanceVersion,
      recipients: [
        {
          characterId: owner.id,
          exp: 0,
          groundLoot: [{ ...grant, state: 'pending', placement: { ...grant.placement, sourceMapInstanceId: 'old-boot' } }],
        },
      ],
    })
    const failed = Promise.withResolvers()
    h.economyDatabase.$client.once('error', failed.resolve)
    proxy.setAvailable(false)
    await failed.promise
    const resumed = await h.reconnect(owner)
    const pool = h.economyDatabase.$client
    const connect = pool.connect.bind(pool)
    const attempt = Promise.withResolvers()
    const monitor = vi.spyOn(pool, 'connect').mockImplementationOnce(async () => {
      try {
        return await connect()
      } catch (error) {
        attempt.resolve()
        throw error
      }
    })
    h.advance(2)
    await attempt.promise
    monitor.mockRestore()
    expect(h.world.ownerGroundLoot(h.village, resumed.peer.connection)).toBeUndefined()
    expect(await rewards.listGroundLoot(owner.id, 1000)).toMatchObject([{ mapInstanceId: 'old-boot' }])
    proxy.setAvailable(true)
    await h.until(() => h.loot(resumed).length, 1)
    const [drop] = h.loot(resumed)
    expect(drop).toMatchObject({ lootId: grant.lootId, expiresAtUtcMilliseconds: 121000, content: grant.content })
    expect(await rewards.listGroundLoot(owner.id, 1000)).toMatchObject([{ mapInstanceId: h.village.mapInstanceId }])
    h.send(resumed, 1, { kind: 'pickup', lootId: grant.lootId })
    await h.until(() => h.result(resumed, 1)?.code, 'CONFIRMED')
    expect((await h.read(owner)).inventory.currency).toBe(109)
    expect(await rewards.listGroundLoot(owner.id, 1000)).toEqual([])
  } finally {
    await proxy.close()
  }
})

test('M8.1 holds twenty PG seats through combat, grace and overlapping economy commits', async () => {
  const h = await harness()
  const players = []
  for (let i = 0; i < 20; i++) {
    const o = await h.travel(await h.create('player' + i))
    if (i < 16) h.position(o, { x: 180, y: 896 })
    players.push(o)
  }
  const buyer = await h.create('buyer')
  h.shop(buyer)
  expect(h.forest.snapshot().players).toHaveLength(20)
  expect(h.forest.reserve(buyer.id)).toBe(false)
  const before = players[0]
  players[0] = await h.reconnect(before, async () => {
    await expect.poll(() => h.leaseStatus(before)).toBe('GRACE')
    expect(h.forest.reserve(buyer.id)).toBe(false)
  })
  await expect.poll(() => h.leaseStatus(before)).toBe('ACTIVE')
  expect(players[0].peer.session.connectionEpoch).not.toBe(before.peer.session.connectionEpoch)
  await h.until(() => players.every((o) => h.world.ownerGroundLoot(h.forest, o.peer.connection)?.update.kind === 'snapshot'), true)
  const fighters = players.slice(16)
  const { drop } = await h.deliver(fighters[0], 9, 'race')
  const rows = async (q, ...args) => (await h.db.$client.query(q, args)).rows
  expect(entrySlime(h.forest).hp).toBe(71)
  h.advance(2)
  const attack = (o) => expect(sendCombatInput(h.world, h.forest, o.peer, { attackPressed: true })).toBe(true)
  attack(fighters[3])
  h.advance(5)
  expect(entrySlime(h.forest).hp).toBe(51)
  h.advance(18)
  const barrier = holdCommit(h.economyDatabase)
  try {
    fighters.forEach(attack)
    h.advance(6)
    expect(entrySlime(h.forest).state).toBe('rewardPending')
    await barrier.entered()
    h.advance(2)
    expect(entrySlime(h.forest).state).toBe('rewardPending')
    h.position(fighters[0], drop.position)
    h.advance(2)
    const pickup = h.send(fighters[0], 1, { kind: 'pickup', lootId: drop.lootId })
    const purchase = h.send(buyer, 1, order)
    await h.until(() => h.result(buyer, 1)?.code, 'CONFIRMED')
    expect(await rows('select id from monster_deaths')).toHaveLength(1)
    barrier.release()
    await h.until(() => entrySlime(h.forest)?.state, 'dead')
    // The grant advances the aggregate before the queued pickup validates its version.
    await h.until(() => h.result(fighters[0], 1)?.code, 'STALE_VERSION')
    expect((await h.read(fighters[0])).inventory.currency).toBe(100)
    expect(h.loot(fighters[0]).some((d) => d.lootId === drop.lootId)).toBe(true)
    h.replay(buyer, purchase)
    h.replay(fighters[0], pickup)
    h.advance(12)
    const retry = h.send(fighters[0], 2, { kind: 'pickup', lootId: drop.lootId })
    await h.until(() => h.result(fighters[0], 2)?.code, 'CONFIRMED')
    h.replay(fighters[0], retry)
    h.advance(3)
    expect(await rows('select id from monster_deaths')).toHaveLength(2)
    const grants = await rows("select character_id,exp from reward_grants where death_id<>'fixture-death:race' order by character_id")
    expect(grants.map((g) => g.character_id)).toEqual(fighters.map((o) => o.id))
    expect(grants.reduce((n, g) => n + Number(g.exp), 0)).toBe(40)
    for (const o of players) {
      const ids = (await rows("select id from personal_loot where character_id=$1 and state='GROUND'", o.id)).map((r) => r.id)
      expect(
        h
          .loot(o)
          .map((d) => d.lootId)
          .sort()
      ).toEqual(ids.sort())
      expect(ids.length > 0).toBe(fighters.includes(o))
      const grant = grants.find((g) => g.character_id === o.id)
      const [row] = await rows('select exp_within_level,currency from characters where id=$1', o.id)
      expect(Number(row.exp_within_level)).toBe(Number(grant?.exp ?? 0))
      expect(Number(row.currency)).toBe(o === fighters[0] ? 109 : 100)
    }
    expect((await h.read(buyer)).inventory.currency).toBe(80)
    expect(await rows('select type,result_code from command_receipts order by type,version')).toEqual([
      { type: 'pickup', result_code: 'STALE_VERSION' },
      { type: 'pickup', result_code: 'CONFIRMED' },
      { type: 'purchase', result_code: 'CONFIRMED' },
    ])
    expect(await rows('select * from inventory_items where quantity<=0')).toEqual([])
  } finally {
    barrier.release()
  }
})

test('M8.1 admits twenty authenticated Forest Entrance sockets and routes the next to another room', async () => {
  const { verifyForestSeats } = await import('../../../apps/server/test/pg-admission.mjs')
  const { hashSessionToken, randomToken } = await import('../../../apps/server/src/auth/security.ts')
  const data = sharedCombatData()
  const { db, world, advance } = await harness({ runtimeData: data })
  const sessions = createPostgresSessionRepository(db)
  const leases = createPostgresPlayLeaseRepository(db)
  const accounts = []
  let play
  for (let i = 0; i < 21; i++) {
    const id = 'seat' + String(i).padStart(2, '0')
    const row = await character(db, id, { lease: false })
    play ??= createCharacterPlay({ world, data, characters: row.characters, leases, sessions })
    const token = randomToken()
    const auth = hashSessionToken(token)
    await sessions.createAuthSession(row.identity.accountId, auth, 600000)
    const { joinTicket } = await play.select(row.identity.accountId, auth, id)
    expect(joinTicket).toBeTruthy()
    accounts.push({ token, joinTicket, id })
  }
  await verifyForestSeats(
    world,
    { protocolVersion: PROTOCOL_VERSION, balanceVersion: data.balanceVersion, mapContentHash: 'runtime-economy' },
    play,
    accounts,
    advance
  )
})
