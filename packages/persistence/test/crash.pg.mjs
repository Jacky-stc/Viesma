import { createPostgresPlayLeaseRepository, createPostgresRewardRepository } from '@viesma/persistence'
import { grantExperience } from '@viesma/simulation'
import { fork, spawn } from 'node:child_process'
import { once } from 'node:events'
import process from 'node:process'
import { setTimeout } from 'node:timers'
import { URL } from 'node:url'
import { expect, test } from 'vitest'
import { makeCharacterRequest } from '../../../apps/server/src/runtime/character-coordinator.ts'
import { fixtureGroundGrant } from '../../../apps/server/test/ground-loot-fixture.mjs'
import { startCommitResponseProxy } from '../../../tools/pg-contract-spike/commit-proxy.mjs'
import { character, data, database, starter } from './fixture.mjs'

test('M8.1 recovers a committed shared grant and an interrupted pickup from the same process', async () => {
  const { db, database: name } = await database()
  const { session, characters, inventory } = await character(db, 'picker')
  for (const id of ['one', 'two']) await character(db, id)
  const rewards = createPostgresRewardRepository(db, {
    grantExperience: (current, exp) => grantExperience(current, exp, data.progression),
    placeLoot: (_, position) => position,
  })
  const room = { mapInstanceId: 'forest', map: { id: 'm1' } }
  const drop = fixtureGroundGrant(room, 'picker', { kind: 'currency', amount: 7 }, { position: { x: 410, y: 896 } })
  const base = { mapId: 'm1', mapInstanceId: 'forest', balanceVersion: drop.balanceVersion }
  await rewards.commitReward({
    ...base,
    deathId: drop.deathId,
    recipients: [{ characterId: 'picker', exp: 0, groundLoot: [{ ...drop, state: 'pending' }] }],
  })
  const intent = { ...base, deathId: 'shared', recipients: ['one', 'two'].map((characterId) => ({ characterId, exp: 20, groundLoot: [] })) }
  const pickup = { lootId: drop.lootId, mapInstanceId: 'forest' }
  const { key, fingerprint } = makeCharacterRequest('connection', 1, 0, { kind: 'pickup', lootId: drop.lootId })
  const mutation = {
    characterId: 'picker',
    expectedVersion: 0,
    next: { ...starter('picker', 7), version: 1 },
    receipt: { key, fingerprint, code: 'CONFIRMED', changed: true, version: 1 },
  }
  const child = fork(
    new URL('../../../apps/server/test/grant-pickup-worker.mjs', import.meta.url),
    [name, JSON.stringify({ session, mutation, pickup, intent })],
    { execArgv: [] }
  )
  const exited = once(child, 'exit')
  try {
    const [signal] = await Promise.race([
      once(child, 'message'),
      exited,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Missing overlap')), 10000).unref()),
    ])
    expect(signal).toBe('grant committed, pickup pending')
    expect((await db.$client.query('select * from command_receipts')).rowCount).toBe(0)
  } finally {
    child.kill('SIGKILL')
    await exited
  }
  expect(await characters.read('picker')).toEqual(starter('picker'))
  expect((await rewards.listGroundLoot('picker', Date.now())).map((d) => d.lootId)).toEqual([drop.lootId])
  const committed = await rewards.findCommittedReward('shared')
  expect(committed).toBeDefined()
  expect(await rewards.commitReward(intent)).toEqual(committed)
  for (const id of ['one', 'two']) expect(await characters.read(id)).toMatchObject({ version: 1, expWithinLevel: 20 })
  expect((await inventory.commit(mutation, pickup)).kind).toBe('committed')
  expect((await inventory.commit(mutation, pickup)).kind).toBe('replayed')
  expect((await characters.read('picker')).inventory.currency).toBe(7)
  expect((await db.$client.query('select * from command_receipts')).rowCount).toBe(1)
  expect(await rewards.listGroundLoot('picker', Date.now())).toEqual([])
})

test.each(['before-commit', 'before-ack', 'before-tick', 'before-notify'])('kills the gameplay process at %s', async (point) => {
  const { db, database: name } = await database()
  const { session, characters } = await character(db, 'alpha', { state: starter('alpha', 100) })
  const child = fork(new URL('../../../apps/server/test/crash-worker.mjs', import.meta.url), [name, point, JSON.stringify(session)], {
    execArgv: [],
  })
  const exited = once(child, 'exit')
  try {
    const [signal] = await Promise.race([
      once(child, 'message'),
      exited,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Crash barrier not reached')), 10000).unref()),
    ])
    expect(signal).toMatchObject({ point, version: point === 'before-notify' ? 1 : 0 })
    if (point === 'before-tick') expect(signal.hp).toBe(7)
  } finally {
    child.kill('SIGKILL')
    await exited
  }
  const leases = createPostgresPlayLeaseRepository(db)
  await leases.closePreviousBoots('restart')
  expect(await leases.acquire({ ...session, sessionEpoch: 'fresh', bootId: 'restart', connectionEpoch: 'new' })).toBe('ACQUIRED')
  const saved = await characters.read('alpha', session.accountId)
  const committed = point !== 'before-commit'
  const consumed = point === 'before-tick'
  expect(saved.version).toBe(committed ? 1 : 0)
  expect(saved.inventory.currency).toBe(committed && !consumed ? 80 : 100)
  expect(saved.inventory.bag[0].quantity).toBe(!committed ? 5 : consumed ? 4 : 6)
  const receipts = await db.$client.query('select type,result_code from command_receipts where session_epoch=$1', [session.sessionEpoch])
  expect(receipts.rows).toEqual(committed ? [{ type: consumed ? 'consume' : 'purchase', result_code: 'CONFIRMED' }] : [])
})

test('aborts authenticated startup before listening if PostgreSQL cannot fence prior boots', async () => {
  const proxy = await startCommitResponseProxy(Number(process.env.VIESMA_TEST_DB_PORT))
  proxy.setAvailable(false)
  const child = spawn(process.execPath, ['apps/server/src/index.ts'], {
    windowsHide: true,
    env: {
      ...process.env,
      VIESMA_SERVER_PORT: '0',
      VIESMA_AUTH_ORIGIN: 'https://localhost',
      POSTGRES_HOST: '127.0.0.1',
      POSTGRES_PORT: String(proxy.port),
      POSTGRES_PASSWORD: process.env.VIESMA_TEST_DB_PASSWORD,
    },
  })
  try {
    let log = ''
    child.stdout.on('data', (chunk) => (log += chunk))
    child.stderr.on('data', (chunk) => (log += chunk))
    const [code] = await once(child, 'close')
    expect(code).not.toBe(0)
    expect(log).toMatch(/connection terminated|ECONNRESET/i)
    expect(log).not.toContain('Viesma server listening')
  } finally {
    child.kill()
    await proxy.close()
  }
})
