import { loadGrayboxGameData } from '@viesma/game-data'
import { createPostgresDatabase, createPostgresInventoryRepository, createPostgresRewardRepository } from '@viesma/persistence'
import { grantExperience, isValidInventory } from '@viesma/simulation'
import process from 'node:process'

const [database, payload] = process.argv.slice(2)
const { session, mutation, pickup, intent } = JSON.parse(payload)
const data = loadGrayboxGameData()
const connect = () =>
  createPostgresDatabase({
    database,
    user: process.env.VIESMA_TEST_DB_ID,
    password: process.env.VIESMA_TEST_DB_PASSWORD,
    port: Number(process.env.VIESMA_TEST_DB_PORT),
    host: '127.0.0.1',
  }).db
const pending = connect()
const writing = Promise.withResolvers()
// Pause the pickup after all its writes, while an independent death commits.
pending.$client.on('connect', (client) => {
  const query = client.query.bind(client)
  client.query = (statement, ...args) => {
    if ((typeof statement === 'string' ? statement : statement.text) === 'commit') {
      writing.resolve()
      return new Promise(() => {})
    }
    return query(statement, ...args)
  }
})
const inventory = createPostgresInventoryRepository(pending, session, (i) => isValidInventory(i, data.items))
const result = inventory.commit(mutation, pickup)
await Promise.race([
  writing.promise,
  result.then(() => {
    throw new Error('Pickup did not reach COMMIT')
  }),
])
const rewards = createPostgresRewardRepository(connect(), {
  grantExperience: (current, exp) => grantExperience(current, exp, data.progression),
  placeLoot: (_, position) => position,
})
await rewards.commitReward(intent)
process.send('grant committed, pickup pending')
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)
