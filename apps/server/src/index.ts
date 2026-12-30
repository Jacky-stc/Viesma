import { Server } from '@colyseus/core'
import { WebSocketTransport } from '@colyseus/ws-transport'
import { loadGrayboxGameData, serializeMapManifest } from '@viesma/game-data'
import {
  createPostgresAccountRepository,
  createPostgresCharacterRepository,
  createPostgresDatabase,
  createPostgresPlayLeaseRepository,
  createPostgresSessionRepository,
  readPostgresConfig,
} from '@viesma/persistence'
import { cavernMapRoomName, mapRoomName, PROTOCOL_VERSION, villageMapRoomName, type JoinVersion } from '@viesma/protocol'
import { isValidInventory } from '@viesma/simulation'
import { createHash, randomUUID } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { createDestinationRoom, createMapRoomClass } from './adapters/map-room.ts'
import { readAuthConfig } from './auth/config.ts'
import { mountAccountAuth } from './auth/http.ts'
import { createPasswordHasher } from './auth/password.ts'
import { createCharacterPlay } from './auth/play.ts'
import { createAuthSecurity } from './auth/security.ts'
import { createWorldCoordinator } from './runtime/world-coordinator.ts'

const host = '127.0.0.1'
const port = Number(process.env.VIESMA_SERVER_PORT ?? 2567)
const auth = readAuthConfig(process.env)
const production = process.env.NODE_ENV === 'production'
const playEnabled = Boolean(auth)
const devGuestDefault = process.argv.includes('--dev-guest') ? '1' : '0'
const guestEnabled = !production && (process.env.VIESMA_DEV_GUEST ?? devGuestDefault) === '1'
const postgres = auth && createPostgresDatabase({ ...readPostgresConfig(process.env), statement_timeout: 5000 })

const gameData = loadGrayboxGameData()
const version: JoinVersion = {
  protocolVersion: PROTOCOL_VERSION,
  balanceVersion: gameData.balanceVersion,
  mapContentHash: createHash('sha256').update(serializeMapManifest(gameData), 'utf8').digest('hex'),
}
console.info('Viesma game data validated', version)

const world = createWorldCoordinator(gameData, version.mapContentHash, {
  clock: { nowMilliseconds: () => performance.now() },
  schedule(wake, intervalMilliseconds) {
    const timer = setInterval(wake, intervalMilliseconds)
    return () => clearInterval(timer)
  },
  nextId: randomUUID,
  ...(postgres && { roomLimit: 14, economyDatabase: postgres.db }),
  createDestination: createDestinationRoom,
  onBacklog: (backlogTicks) => console.warn('Viesma world tick backlog', { backlogTicks }),
  onBacklogRecovered: (recoveryMilliseconds, catchUpTicks) =>
    console.info('Viesma world tick backlog recovered', { recoveryMilliseconds, catchUpTicks }),
})
const sessions = postgres && createPostgresSessionRepository(postgres.db)
const leases = postgres && createPostgresPlayLeaseRepository(postgres.db)
const play =
  postgres &&
  sessions &&
  leases &&
  createCharacterPlay({
    world,
    data: gameData,
    characters: createPostgresCharacterRepository(postgres.db, (inventory) => isValidInventory(inventory, gameData.items)),
    sessions,
    leases,
  })
if (playEnabled) await leases?.closePreviousBoots(world.bootId)
const stopCleanup = playEnabled ? play?.startCleanup() : undefined
const admission =
  auth && play && playEnabled
    ? { play, origin: auth.origin, sessionHash: createAuthSecurity(auth).sessionHash }
    : !auth && guestEnabled
      ? 'guest'
      : 'disabled'
const server = new Server({
  transport: new WebSocketTransport({
    maxPayload: 4096,
    ...(auth && {
      beforeUpgrade: (request: Request) => {
        if (request.headers.get('origin') !== auth.origin || new URL(request.url).searchParams.has('reconnectionToken')) {
          return new Response(null, { status: 403 })
        }
      },
    }),
  }),
  greet: false,
  ...(auth &&
    postgres &&
    sessions &&
    play && {
      express: async (app) => {
        mountAccountAuth(app, auth, {
          accounts: createPostgresAccountRepository(postgres.db),
          sessions,
          passwords: await createPasswordHasher(),
          play: { service: play, enabled: playEnabled },
        })
      },
    }),
})
if (postgres)
  server.onShutdown(async () => {
    stopCleanup?.()
    await postgres.close()
  })
server.define(mapRoomName, createMapRoomClass(world, version, 15, 'm1', admission))
server.define(villageMapRoomName, createMapRoomClass(world, version, 15, 'village', admission))
server.define(cavernMapRoomName, createMapRoomClass(world, version, 15, 'm4', admission))
await server.listen(port, host)

console.info(`Viesma server listening at http://${host}:${port}`)
