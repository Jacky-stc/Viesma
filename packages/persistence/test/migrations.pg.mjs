import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { promisify } from 'node:util'
import { expect, test } from 'vitest'
import { makeCharacterRequest } from '../../../apps/server/src/runtime/character-coordinator.ts'
import { createPostgresCharacterRepository, createPostgresInventoryRepository, migratePostgres } from '../src/index.ts'
import { migrationsFolder } from '../src/migrate.ts'
import { account, character, database, memory, starter, validateInventory } from './fixture.mjs'

const journal = JSON.parse(await readFile(join(migrationsFolder, 'meta/_journal.json'), 'utf8'))
const run = promisify(execFile)

async function verifyHistory(db, entries = journal.entries) {
  const { rows } = await db.$client.query('select hash, created_at from drizzle.__drizzle_migrations order by id')
  const hashes = await Promise.all(
    entries.map(async ({ tag, when }) => ({
      hash: createHash('sha256')
        .update(await readFile(join(migrationsFolder, `${tag}.sql`)))
        .digest('hex'),
      created_at: String(when),
    }))
  )
  expect(rows).toEqual(hashes)
}

test('migrates an empty database and repeats without changing migration history', async () => {
  const { db, database: target } = await database({ migrate: false })
  async function migrateFromCli() {
    return run(process.execPath, [fileURLToPath(new URL('../src/migrate-cli.ts', import.meta.url))], {
      windowsHide: true,
      timeout: 10000,
      env: {
        ...process.env,
        POSTGRES_HOST: '127.0.0.1',
        POSTGRES_PORT: process.env.VIESMA_TEST_DB_PORT,
        POSTGRES_USER: process.env.VIESMA_TEST_DB_ID,
        POSTGRES_PASSWORD: process.env.VIESMA_TEST_DB_PASSWORD,
        POSTGRES_DB: target,
      },
    })
  }
  expect((await migrateFromCli()).stdout).toContain('PostgreSQL migrations are current.')
  await verifyHistory(db)
  await migrateFromCli()
  await verifyHistory(db)
  const { rows } = await db.$client.query(`select tablename from pg_tables where schemaname = 'public' order by tablename`)
  expect(rows.map(({ tablename }) => tablename)).toEqual([
    'accounts',
    'auth_sessions',
    'characters',
    'command_receipts',
    'inventory_items',
    'monster_deaths',
    'personal_loot',
    'play_sessions',
    'reward_grants',
  ])
})

test('upgrades an applied character migration and retains existing rows and journal hashes', async () => {
  const { db } = await database({ migrate: false })
  const first = journal.entries.slice(0, 1)
  const previousMigrations = await mkdtemp(join(process.env.VIESMA_TEST_DB_TEMP, 'initial-migration-'))
  await mkdir(join(previousMigrations, 'meta'))
  await writeFile(join(previousMigrations, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: first }))
  const filename = `${first[0].tag}.sql`
  await copyFile(join(migrationsFolder, filename), join(previousMigrations, filename))
  await migrate(db, { migrationsFolder: previousMigrations })
  await verifyHistory(db, first)
  const id = await account(db)
  const { characters } = await character(db, 'before-upgrade', { accountId: id })
  expect((await db.$client.query(`select to_regclass('public.command_receipts') as relation`)).rows[0].relation).toBeNull()
  await migratePostgres(db)
  await verifyHistory(db)
  expect(await characters.read('before-upgrade', id)).toEqual(starter('before-upgrade'))
})

test('restores a custom-format backup including committed economy and receipts into an empty database', async () => {
  const source = await database()
  const target = await database({ migrate: false })
  const state = starter('backup-owner', 500)
  const { characters, inventory, identity, session } = await character(source.db, state.characterId, { state })
  const { coordinator, mutation } = memory(state)
  const request = makeCharacterRequest('original-epoch', 1, 0, {
    kind: 'purchase',
    npcId: 'npc_guide',
    itemDefinitionId: 'hp_potion',
    quantity: 2,
  })
  expect(coordinator.execute(state.characterId, request, true)).toBe('CONFIRMED')
  expect((await inventory.commit(mutation())).kind).toBe('committed')
  const expected = await characters.read(state.characterId, identity.accountId)
  const expectedReceipt = await inventory.findReceipt(state.characterId, request.key)
  const container = process.env.VIESMA_TEST_DB_CONTAINER
  const native = process.env.VIESMA_TEST_POSTGRES_BIN
  const backup = native ? join(process.env.VIESMA_TEST_DB_TEMP, 'economy.dump') : '/tmp/economy.dump'
  const common = [
    '-h',
    '127.0.0.1',
    '-p',
    native ? process.env.VIESMA_TEST_DB_PORT : '5432',
    '-U',
    process.env.VIESMA_TEST_DB_ID,
    '--no-password',
  ]
  async function pgTool(tool, args) {
    const options = { env: { ...process.env, PGPASSWORD: process.env.VIESMA_TEST_DB_PASSWORD }, windowsHide: true, timeout: 15000 }
    if (native) {
      await run(join(native, tool + (process.platform === 'win32' ? '.exe' : '')), [...common, ...args], options)
    } else {
      if (!/^[0-9a-f]{12,64}$/.test(container)) throw new Error('Missing isolated PostgreSQL container')
      delete options.env.DOCKER_HOST
      await run('docker', ['exec', '-e', 'PGPASSWORD', container, tool, ...common, ...args], options)
    }
  }
  await pgTool('pg_dump', ['--format=custom', '--no-owner', '--file', backup, '--dbname', source.database])
  await pgTool('pg_restore', ['--single-transaction', '--exit-on-error', '--no-owner', '--dbname', target.database, backup])
  await verifyHistory(target.db)
  await migratePostgres(target.db)
  await verifyHistory(target.db)
  expect(await createPostgresCharacterRepository(target.db, validateInventory).read(state.characterId, identity.accountId)).toEqual(
    expected
  )
  expect(
    await createPostgresInventoryRepository(target.db, session, validateInventory).findReceipt(state.characterId, request.key)
  ).toEqual(expectedReceipt)
})
