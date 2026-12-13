import { currencyLimit, stackableItemLimit } from '@viesma/domain'
import { villagePotionPrices } from '@viesma/game-data'
import { randomUUID } from 'node:crypto'
import { expect, test, vi } from 'vitest'
import { makeCharacterRequest } from '../../../apps/server/src/runtime/character-coordinator.ts'
import { createPostgresCharacterRepository, createPostgresInventoryRepository, createPostgresSessionRepository } from '../src/index.ts'
import { account, character, database, memory, starter, validateInventory } from './fixture.mjs'

test('enforces ownership, keys, safe bounds and mutually exclusive bag and equipment locations', async () => {
  const { db } = await database()
  const { identity, session, characters } = await character(db, 'owner')
  const other = await character(db, 'other')
  const sql = (query, values) => db.$client.query(query, values)
  async function rejects(query, values, code, constraint) {
    await expect(sql(query, values)).rejects.toMatchObject({ code, ...(constraint && { constraint }) })
  }
  await rejects(
    `insert into accounts (id, normalized_handle, password_hash) values ($1, 'duplicate', 'fixture-hash')`,
    [identity.accountId],
    '23505',
    'accounts_pkey'
  )
  await rejects(
    `insert into accounts (id, normalized_handle, password_hash) select $1, normalized_handle, password_hash from accounts where id = $2`,
    [randomUUID(), identity.accountId],
    '23505',
    'accounts_normalized_handle_unique'
  )
  await rejects(`update characters set normalized_name = 'owner' where id = 'other'`, [], '23505', 'characters_normalized_name_unique')
  await rejects(`update characters set account_id = $1 where id = 'owner'`, [other.identity.accountId], '23503', 'play_sessions_owner_fk')
  expect(await characters.read('owner', other.identity.accountId)).toBeUndefined()
  const sessions = createPostgresSessionRepository(db)
  expect(await sessions.findActivePlaySession(identity.accountId)).toEqual(session)
  await sql(`insert into auth_sessions (token_hash, account_id, expires_at) values ('fixture-token-hash', $1, now())`, [identity.accountId])
  await rejects(
    `insert into auth_sessions (token_hash, account_id, expires_at) values ('fixture-token-hash', $1, now())`,
    [other.identity.accountId],
    '23505',
    'auth_sessions_pkey'
  )
  await rejects(
    `insert into auth_sessions (token_hash, account_id, expires_at) values ('orphan', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', now())`,
    [],
    '23503'
  )
  const second = await character(db, 'second-character', { accountId: identity.accountId, lease: false })
  await rejects(
    `update characters set account_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' where id = 'second-character'`,
    [],
    '23503',
    'characters_account_id_accounts_id_fk'
  )
  const anotherLease = `insert into play_sessions (session_epoch, account_id, character_id, boot_id, connection_epoch, status)
    values ('second-lease', $1, $2, 'boot', 'different-connection', $3)`
  await sql(`update play_sessions set status = 'GRACE' where session_epoch = $1`, [session.sessionEpoch])
  expect(await sessions.findActivePlaySession(identity.accountId)).toEqual(session)
  await rejects(anotherLease, [identity.accountId, second.identity.characterId, 'ACTIVE'], '23505', 'play_sessions_live_account_idx')
  await rejects(anotherLease, [other.identity.accountId, identity.characterId, 'CLOSED'], '23503', 'play_sessions_owner_fk')
  await sql(anotherLease, [identity.accountId, identity.characterId, 'CLOSED'])

  for (const [column, value, constraint] of [
    ['currency', -1, 'characters_currency_check'],
    ['version', -1, 'characters_version_check'],
    ['version', '9007199254740992', 'characters_version_check'],
    ['unspent_ap', -1, 'characters_progression_check'],
    ['level', 0, 'characters_level_check'],
    ['exp_within_level', -1, 'characters_progression_check'],
  ])
    await rejects(`update characters set ${column} = $1 where id = 'owner'`, [value], '23514', constraint)
  await rejects(`update characters set currency = $1 where id = 'owner'`, [currencyLimit + 1], '22003')

  const insert = `insert into inventory_items (character_id, definition_id, quantity, metadata, bag_slot, equipment_slot, item_instance_id)
    values ($1, 'hp_potion', $2, $3, $4, $5, $6)`
  for (const [params, code, constraint] of [
    [['owner', 1, '{}', 0, null, null], '23505', 'inventory_items_bag_location_idx'],
    [['owner', 1, '{}', null, 'weapon', 'new-instance'], '23505', 'inventory_items_equipment_location_idx'],
    [['other', 1, '{}', 5, null, 'starter:owner'], '23505', 'inventory_items_item_instance_id_unique'],
    [['missing', 1, '{}', 5, null, null], '23503', 'inventory_items_character_id_characters_id_fk'],
    [['owner', 1, '{}', 24, null, null], '23514', 'inventory_items_bag_slot_check'],
    [['owner', 1, '{}', 5, 'armor', 'new-instance'], '23514', 'inventory_items_location_check'],
    [['owner', 1, '{}', null, null, null], '23514', 'inventory_items_location_check'],
    [['owner', 0, '{}', 5, null, null], '23514', 'inventory_items_quantity_check'],
    [['owner', stackableItemLimit + 1, '{}', 5, null, null], '23514', 'inventory_items_quantity_check'],
    [['owner', 2, '{}', 5, null, 'new-instance'], '23514', 'inventory_items_instance_check'],
    [['owner', 1, '{}', null, 'armor', null], '23514', 'inventory_items_equipped_instance_check'],
    [['owner', 1, '[]', 5, null, null], '23514', 'inventory_items_metadata_check'],
  ])
    await rejects(insert, params, code, constraint)
  const { rows } = await sql(
    `select indexdef from pg_indexes where indexname in ('inventory_items_bag_location_idx', 'inventory_items_equipment_location_idx')`
  )
  expect(rows.map(({ indexdef }) => indexdef)).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/UNIQUE INDEX .*bag_location.*WHERE .*bag_slot IS NOT NULL/),
      expect.stringMatching(/UNIQUE INDEX .*equipment_location.*WHERE .*equipment_slot IS NOT NULL/),
    ])
  )
})

test('initializes starter state once and reads character and item rows from one snapshot', async () => {
  const { db, connect } = await database()
  const reader = createPostgresCharacterRepository(connect('m71-snapshot-reader'), validateInventory)
  const writer = createPostgresCharacterRepository(db, validateInventory)
  const id = await account(db)
  const identity = { accountId: id, characterId: 'parallel', displayName: 'Parallel', normalizedName: 'parallel' }
  const initial = starter(identity.characterId)
  const create = vi.fn(() => initial)
  expect(await Promise.all([writer.initialize(identity, create), reader.initialize(identity, create)])).toEqual([initial, initial])
  expect(create).toHaveBeenCalledOnce()
  const lock = await db.$client.connect()
  let reading
  try {
    await lock.query('begin')
    await lock.query('lock table inventory_items in access exclusive mode')
    await lock.query(`update characters set version = 1 where id = 'parallel'`)
    await lock.query(`update inventory_items set quantity = quantity + 1 where character_id = 'parallel' and bag_slot = 0`)
    reading = reader.read(identity.characterId, id)
    await expect
      .poll(
        async () => {
          const { rows } = await db.$client.query(`select pid from pg_stat_activity where application_name = 'm71-snapshot-reader'
        and wait_event_type = 'Lock' and query like '%from "inventory_items"%'`)
          return rows.length
        },
        { timeout: 5000, interval: 25 }
      )
      .toBe(1)
    await lock.query('commit')
    expect(await reading).toEqual(initial)
    const next = await reader.read(identity.characterId, id)
    expect(next.version).toBe(1)
    expect(next.inventory.bag[0].quantity).toBe(initial.inventory.bag[0].quantity + 1)
  } finally {
    await lock.query('rollback')
    lock.release()
    await reading
  }
})

test('round-trips metadata, opaque identifiers and the largest safe integer with memory packing parity', async () => {
  const { db } = await database()
  const initial = starter('識別🧪')
  const { characters, inventory, session } = await character(db, initial.characterId, { state: initial })
  const mem = memory(initial)
  const metadata = Object.fromEntries([
    ['z\0', '繁體\0\uD800'],
    ['\uDC00', '🧪'],
    ['__proto__', 'own'],
    ['maximum', Number.MAX_SAFE_INTEGER],
    ['zero', -0],
  ])
  const grant = { itemDefinitionId: 'hp_potion', quantity: 2, metadata }
  for (const [id, value] of [
    ['first', grant],
    ['second', { ...grant, metadata: Object.fromEntries(Object.entries(metadata).reverse()) }],
    ['equipment', { itemDefinitionId: 'training_sword', quantity: 1, itemInstanceId: '裝備🧪' }],
  ]) {
    expect(mem.coordinator.insert(initial.characterId, id, value)).toBe('CONFIRMED')
    expect((await inventory.commit(mem.mutation())).kind).toBe('committed')
    expect(await characters.read(initial.characterId)).toEqual(mem.store.read(initial.characterId))
  }
  const current = await characters.read(initial.characterId)
  expect(current.inventory.bag.find((item) => item?.metadata['z\0'])?.quantity).toBe(4)
  expect(Object.is(current.inventory.bag.find((item) => item?.metadata['z\0'])?.metadata.zero, -0)).toBe(true)
  for (const [index, badId] of ['contains\0nul', 'lone\uD800'].entries()) {
    const other = starter(`bad-identifier-${index}`)
    const dbFixture = await character(db, other.characterId, { state: other })
    const otherMem = memory(other)
    expect(
      otherMem.coordinator.insert(other.characterId, 'unsupported', {
        itemDefinitionId: 'training_sword',
        quantity: 1,
        itemInstanceId: badId,
      })
    ).toBe('CONFIRMED')
    expect(await dbFixture.inventory.commit(otherMem.mutation())).toEqual({ kind: 'invalid_inventory' })
    expect(await dbFixture.inventory.findReceipt(other.characterId, otherMem.mutation().receipt.key)).toBeUndefined()
  }
  await expect(characters.read('contains\0nul')).rejects.toThrow('Invalid PostgreSQL identifier')
  await expect(characters.read('🧪'.repeat(129))).rejects.toThrow('Invalid PostgreSQL identifier')
  await db.$client.query('update characters set version = $1, str = $1, currency = $2 where id = $3', [
    String(Number.MAX_SAFE_INTEGER),
    currencyLimit,
    initial.characterId,
  ])
  const maximum = await characters.read(initial.characterId)
  expect(maximum).toMatchObject({
    version: Number.MAX_SAFE_INTEGER,
    baseAttributes: { str: Number.MAX_SAFE_INTEGER },
    inventory: { currency: currencyLimit },
  })
  expect(() => JSON.stringify(maximum)).not.toThrow()
  const key = makeCharacterRequest('original-epoch', Number.MAX_SAFE_INTEGER, maximum.version, {
    kind: 'ap',
    deltas: { str: 0, dex: 0, int: 0, luk: 0 },
  })
  const receipt = { key: key.key, fingerprint: key.fingerprint, version: maximum.version, changed: false, code: 'CONFIRMED' }
  expect(await inventory.commit({ characterId: initial.characterId, expectedVersion: maximum.version, next: maximum, receipt })).toEqual({
    kind: 'committed',
    receipt,
  })
  const lookup = createPostgresInventoryRepository(db, session, validateInventory)
  expect(await lookup.findReceipt(initial.characterId, key.key)).toEqual(receipt)
})

test('swaps a full bag atomically, replays one receipt and rejects a conflicting payload before version checking', async () => {
  const { db, connect } = await database()
  const initial = starter('swapper')
  const filled = { kind: 'stack', itemDefinitionId: 'hp_potion', quantity: 99, metadata: {} }
  const swap = { ...initial.inventory.equipment.weapon, itemInstanceId: 'other-sword' }
  const state = {
    ...initial,
    inventory: { ...initial.inventory, bag: initial.inventory.bag.map((_, slot) => (slot === 0 ? swap : filled)) },
  }
  const { characters, inventory, session } = await character(db, state.characterId, { state })
  const peer = createPostgresInventoryRepository(connect(), session, validateInventory)
  const mem = memory(state)
  const operation = { kind: 'equip', bagSlot: 0, slot: 'weapon', itemInstanceId: swap.itemInstanceId }
  const request = makeCharacterRequest('original-epoch', 1, state.version, operation)
  expect(mem.coordinator.execute(state.characterId, request, true)).toBe('CONFIRMED')
  const mutation = mem.mutation()
  const committed = await Promise.all([inventory.commit(mutation), peer.commit(mutation)])
  expect(committed.map(({ kind }) => kind).sort()).toEqual(['committed', 'replayed'])
  const next = await characters.read(state.characterId)
  expect(next).toEqual(mem.store.read(state.characterId))
  expect(next.inventory.bag[0].itemInstanceId).toBe('starter:swapper')
  expect(next.inventory.equipment.weapon.itemInstanceId).toBe('other-sword')
  expect(await peer.findReceipt(state.characterId, request.key)).toEqual(mutation.receipt)
  const conflicting = makeCharacterRequest('original-epoch', 1, 0, { ...operation, itemInstanceId: 'different-sword' })
  expect(mem.coordinator.execute(state.characterId, conflicting, true)).toBe('REQUEST_CONFLICT')
  expect(await inventory.commit({ ...mutation, receipt: { ...mutation.receipt, fingerprint: conflicting.fingerprint } })).toEqual({
    kind: 'conflict',
  })
  const staleKey = makeCharacterRequest('original-epoch', 2, 0, operation).key
  const stale = { ...mutation, receipt: { ...mutation.receipt, key: staleKey } }
  expect(await inventory.commit(stale)).toEqual(mem.store.commit(stale))
  expect(await inventory.findReceipt(state.characterId, staleKey)).toBeUndefined()
  const { rows } = await db.$client.query(
    `select count(*)::int as count from inventory_items where character_id = $1 and item_instance_id is not null`,
    [state.characterId]
  )
  expect(rows[0].count).toBe(2)
  expect(await peer.findReceipt('different-owner', request.key)).toBeUndefined()
  const duplicate = await character(db, 'other-owner')
  const wrong = memory(starter('other-owner'))
  expect(
    wrong.coordinator.insert('other-owner', 'duplicate', { itemDefinitionId: 'training_sword', quantity: 1, itemInstanceId: 'other-sword' })
  ).toBe('CONFIRMED')
  expect(await duplicate.inventory.commit(wrong.mutation())).toEqual({ kind: 'invalid_inventory' })
  expect(await duplicate.characters.read('other-owner')).toEqual(starter('other-owner'))
})

test('persists a server-priced purchase and rolls the bag, purse, version and receipt back together', async () => {
  const { db } = await database()
  const initial = starter('purchase-owner', 10000)
  const { characters, inventory, session } = await character(db, initial.characterId, { state: initial })
  const mem = memory(initial)
  const operation = { kind: 'purchase', npcId: 'npc_guide', itemDefinitionId: 'hp_potion', quantity: 99 }
  const request = makeCharacterRequest('original-epoch', 1, 0, operation)
  expect(mem.coordinator.execute(initial.characterId, request, true)).toBe('CONFIRMED')
  const candidate = mem.mutation()
  await db.$client.query(`create function fail_purchase_receipt() returns trigger language plpgsql as $$ begin
    raise check_violation using message = 'fixture rejected commit'; end $$;
    create constraint trigger fail_purchase_receipt after insert on command_receipts deferrable initially deferred
    for each row execute function fail_purchase_receipt();`)
  await expect(inventory.commit(candidate)).rejects.toMatchObject({ cause: { code: '23514' } })
  expect(await characters.read(initial.characterId)).toEqual(initial)
  expect(await inventory.findReceipt(initial.characterId, request.key)).toBeUndefined()
  await db.$client.query('drop trigger fail_purchase_receipt on command_receipts')
  expect(await inventory.commit(candidate)).toEqual({ kind: 'committed', receipt: candidate.receipt })
  const next = await characters.read(initial.characterId)
  expect(next).toEqual(mem.store.read(initial.characterId))
  expect(next.inventory.currency).toBe(initial.inventory.currency - operation.quantity * villagePotionPrices.hp_potion)
  expect(next.inventory.bag.filter((item) => item?.itemDefinitionId === 'hp_potion')).toHaveLength(2)
  expect(await inventory.commit(candidate)).toEqual({ kind: 'replayed', receipt: candidate.receipt })
  const denied = makeCharacterRequest('new-connection', 1, next.version, { ...operation, quantity: 1000 })
  expect(mem.coordinator.execute(initial.characterId, denied, true)).toBe('INSUFFICIENT_CURRENCY')
  const deniedMutation = mem.mutation()
  expect(await inventory.commit(deniedMutation)).toEqual({ kind: 'committed', receipt: deniedMutation.receipt })
  expect(await characters.read(initial.characterId)).toEqual(next)
  const other = makeCharacterRequest('original-epoch', 1, 0, { ...operation, quantity: 1 })
  expect(await inventory.commit({ ...candidate, receipt: { ...candidate.receipt, fingerprint: other.fingerprint } })).toEqual({
    kind: 'conflict',
  })
  await expect(
    db.$client.query(`insert into command_receipts select * from command_receipts where character_id = $1 and request_key = $2`, [
      initial.characterId,
      request.key,
    ])
  ).rejects.toMatchObject({ code: '23505', constraint: 'command_receipts_identity_pk' })
  await expect(
    db.$client.query(`update command_receipts set session_epoch = 'unknown-lease' where character_id = $1`, [initial.characterId])
  ).rejects.toMatchObject({ code: '23503', constraint: 'command_receipts_lease_fk' })
  await db.$client.query(`update play_sessions set status = 'CLOSED' where session_epoch = $1`, [session.sessionEpoch])
  await db.$client.query(
    `insert into play_sessions (session_epoch, account_id, character_id, boot_id, connection_epoch, status)
    values ('next-lease', $1, $2, 'boot', 'connection', 'ACTIVE')`,
    [session.accountId, session.characterId]
  )
  const nextLease = createPostgresInventoryRepository(db, { ...session, sessionEpoch: 'next-lease' }, validateInventory)
  expect(await nextLease.findReceipt(initial.characterId, request.key)).toBeUndefined()
  expect(await inventory.findReceipt(initial.characterId, request.key)).toEqual(candidate.receipt)
  const wrongOwner = createPostgresInventoryRepository(db, { ...session, accountId: randomUUID() }, validateInventory)
  expect(await wrongOwner.findReceipt(initial.characterId, request.key)).toBeUndefined()
})
