import { createPostgresCharacterRepository, createPostgresDatabase } from '@viesma/persistence'
import { PROTOCOL_VERSION } from '@viesma/protocol'
import { isValidInventory, placePlayerAtSpawn, playerFeet } from '@viesma/simulation'
import { randomUUID } from 'node:crypto'
import process from 'node:process'
import { clearInterval, setImmediate, setInterval } from 'node:timers'
import { createWorldCoordinator } from '../src/runtime/world-coordinator.ts'
import { combatPeer, sharedCombatData } from './shared-combat-fixture.mjs'

const [database, point, encoded] = process.argv.slice(2)
const session = JSON.parse(encoded)
const { db } = createPostgresDatabase({
  database,
  user: process.env.VIESMA_TEST_DB_ID,
  host: '127.0.0.1',
  port: Number(process.env.VIESMA_TEST_DB_PORT),
  password: process.env.VIESMA_TEST_DB_PASSWORD,
})
const data = sharedCombatData()
const aggregate = await createPostgresCharacterRepository(db, (i) => isValidInventory(i, data.items)).read(session.characterId)
let frame = 0
let wake
const world = createWorldCoordinator(data, 'crash', {
  economyDatabase: db,
  nextId: randomUUID,
  clock: { nowMilliseconds: () => (frame * 1000) / 30 + 0.0001 },
  schedule(fn) {
    wake = fn
    return () => {}
  },
})
const room = world.createRoom('village')
const peer = combatPeer()
const play = { ...session, connectionEpoch: randomUUID(), authorized: () => true, released() {}, update() {} }
if (!world.join(room, peer, { play, aggregate })) throw new Error('join failed')
step()
const consume = point === 'before-tick'
const body = room.player(session.characterId)
const feet = playerFeet(body)
const shop = data.guide.npc.position
room.respawn(
  peer.connection,
  consume
    ? { ...body, vitals: { ...body.vitals, hp: 7 } }
    : placePlayerAtSpawn(body, { x: body.position.x + shop.x - feet.x, y: body.position.y + shop.y - feet.y }, 'right')
)
function step() {
  frame++
  wake()
}
const timer = setInterval(step, 10)
// Keep the process at the boundary until the parent forcibly terminates it.
function barrier() {
  clearInterval(timer)
  process.send({ point, version: world.inventory(room, peer.connection).characterVersion, hp: room.player(session.characterId).vitals.hp })
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)
}
peer.inventory = () => {
  if (point === 'before-notify') barrier()
}
const seen = new WeakSet()
let committed = false
db.$client.on('acquire', (client) => {
  if (seen.has(client)) return
  seen.add(client)
  const query = client.query.bind(client)
  let writing = false
  client.query = async (statement, ...args) => {
    const sql = typeof statement === 'string' ? statement : statement.text
    if (sql.startsWith('insert into "command_receipts"')) writing = true
    if (sql !== 'commit') return query(statement, ...args)
    if (writing && point === 'before-commit') barrier()
    const result = await query(statement, ...args)
    if (writing) {
      writing = false
      committed = true
      if (point === 'before-ack') barrier()
      if (consume) clearInterval(timer)
    } else if (committed && consume) {
      // The post-commit aggregate read has finished. Let its completion enter
      // the queue with the tick clock stopped.
      setImmediate(barrier)
    }
    return result
  }
})
step()
step()
const { connectionEpoch, mapEpoch } = peer.session
const header = {
  protocolVersion: PROTOCOL_VERSION,
  connectionEpoch,
  mapEpoch,
  requestEpoch: connectionEpoch,
  requestId: 1,
  expectedCharacterVersion: aggregate.version,
}
if (consume) world.requestGroundLoot(room, peer.connection, { ...header, bagSlot: 0, itemDefinitionId: 'hp_potion' }, 'consume')
else world.requestPurchase(room, peer.connection, { ...header, npcId: 'npc_guide', itemDefinitionId: 'hp_potion', quantity: 1 })
