import { loadGrayboxGameData } from '@viesma/game-data'
import { createCharacterAggregate, createStarterInventory, isValidInventory } from '@viesma/simulation'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { afterEach, beforeAll, expect, vi } from 'vitest'
import { createCharacterCoordinator } from '../../../apps/server/src/runtime/character-coordinator.ts'
import { createMemoryCharacterRepository } from '../../../apps/server/src/runtime/memory-character-repository.ts'
import {
  createPostgresCharacterRepository,
  createPostgresDatabase,
  createPostgresInventoryRepository,
  migratePostgres,
} from '../src/index.ts'

const { VIESMA_TEST_DB_ID: name, VIESMA_TEST_DB_PORT: port, VIESMA_TEST_DB_PASSWORD: password } = process.env
if (!/^viesma_pg_[0-9a-f]{16}$/.test(name ?? '') || !port || !password) {
  throw new Error('The PostgreSQL tests require an isolated cluster. Run pnpm run test:postgres.')
}

export const data = loadGrayboxGameData()
export const validateInventory = (inventory) => isValidInventory(inventory, data.items)

const connections = []

function open(database, applicationName, hostPort = port) {
  return createPostgresDatabase({
    user: name,
    database,
    host: '127.0.0.1',
    port: Number(hostPort),
    password,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
    application_name: applicationName,
  })
}

beforeAll(async () => {
  const admin = open(name, 'm71-cluster-admin')
  try {
    const {
      rows: [row],
    } = await admin.db.$client.query(`select current_user as role, current_database() as db,
      current_setting('server_version_num') as version, current_setting('server_encoding') as encoding`)
    expect(row).toEqual({ role: name, db: name, version: '180007', encoding: 'UTF8' })
  } finally {
    await admin.close()
  }
})

afterEach(async () => {
  await Promise.all(connections.splice(0).map(({ close }) => close()))
})

export async function database({ migrate = true } = {}) {
  const database = `${name}_${randomUUID().replaceAll('-', '').slice(0, 12)}`
  const cluster = open(name, 'm71-cluster-admin')
  try {
    await cluster.db.$client.query(`create database "${database}"`)
  } finally {
    await cluster.close()
  }
  function connect(applicationName = 'm71-fixture', hostPort) {
    const connection = open(database, applicationName, hostPort)
    connections.push(connection)
    return connection.db
  }
  const db = connect()
  if (migrate) await migratePostgres(db)
  return { db, connect, database }
}

export function starter(characterId, currency = 0) {
  return {
    ...createCharacterAggregate(characterId),
    inventory: { ...createStarterInventory(data.items, `starter:${characterId}`), currency },
  }
}

export async function account(db) {
  const id = randomUUID()
  await db.$client.query('insert into accounts (id, normalized_handle, password_hash) values ($1, $2, $3)', [
    id,
    `player-${id}`,
    'fixture-hash',
  ])
  return id
}

export async function character(db, characterId, { state = starter(characterId), accountId, lease = true } = {}) {
  accountId ??= await account(db)
  const characters = createPostgresCharacterRepository(db, validateInventory)
  const identity = { characterId, accountId, displayName: characterId, normalizedName: characterId.toLowerCase() }
  const session = { accountId, characterId, sessionEpoch: `lease:${characterId}` }
  await characters.initialize(identity, () => state)
  if (lease) {
    await db.$client.query(
      `insert into play_sessions (session_epoch, account_id, character_id, boot_id, connection_epoch, status)
      values ($1, $2, $3, 'boot', 'connection', 'ACTIVE')`,
      [session.sessionEpoch, accountId, characterId]
    )
  }
  return { characters, identity, session, inventory: createPostgresInventoryRepository(db, session, validateInventory) }
}

export function memory(state) {
  const store = createMemoryCharacterRepository(data.items)
  store.initialize(state.characterId, () => state)
  const commit = vi.fn(store.commit)
  return {
    commit,
    store,
    coordinator: createCharacterCoordinator(data, () => {}, { ...store, commit }),
    mutation: () => commit.mock.lastCall[0],
  }
}
