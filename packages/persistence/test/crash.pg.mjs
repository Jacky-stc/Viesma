import { createPostgresPlayLeaseRepository } from '@viesma/persistence'
import { fork, spawn } from 'node:child_process'
import { once } from 'node:events'
import process from 'node:process'
import { setTimeout } from 'node:timers'
import { URL } from 'node:url'
import { expect, test } from 'vitest'
import { startCommitResponseProxy } from '../../../tools/pg-contract-spike/commit-proxy.mjs'
import { character, database, starter } from './fixture.mjs'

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
