import type { AccountId, CharacterEconomy, CharacterId, SessionEpoch } from '@viesma/domain'
import type { GameData } from '@viesma/game-data'
import type {
  createPostgresCharacterRepository,
  createPostgresPlayLeaseRepository,
  createPostgresSessionRepository,
  PlayLease,
} from '@viesma/persistence'
import type { CharacterError, CharacterSelection, MapAdmission } from '@viesma/protocol'
import { randomUUID } from 'node:crypto'
import { createStarterCharacter } from '../runtime/character-coordinator.ts'
import type { MapRuntime } from '../runtime/map-runtime.ts'
import type { RoomPeer, WorldCoordinator, WorldPlayLease } from '../runtime/world-coordinator.ts'
import { randomToken } from './security.ts'

type CharacterRepository = ReturnType<typeof createPostgresCharacterRepository>
type LeaseRepository = ReturnType<typeof createPostgresPlayLeaseRepository>
type Sessions = Pick<ReturnType<typeof createPostgresSessionRepository>, 'findAuthSessionDetails'>
type Phase = 'selected' | 'joining' | 'active' | 'closing'
type Entry = {
  readonly lease: PlayLease
  readonly authHash: string
  readonly joinTicket: string
  joinUntil: number
  readonly authUntil: number
  readonly play: WorldPlayLease
  readonly runtimeDone: Promise<void>
  readonly releaseRuntime: () => void
  phase: Phase
  connectionEpoch: string
  graceWritePending?: boolean
  write: Promise<void>
  closeTask?: Promise<void> | undefined
}

const joinLifetimeMilliseconds = 60_000
const maxPlayEntries = 140
const revalidateIntervalMilliseconds = 1000

export function createCharacterPlay({
  world,
  data,
  characters,
  leases,
  sessions,
}: {
  world: WorldCoordinator
  data: GameData
  characters: CharacterRepository
  leases: LeaseRepository
  sessions: Sessions
}) {
  const entries = new Map<string, Entry>()
  const tickets = new Map<string, Entry>()
  let selecting = 0
  let sweeping = false

  function stop(entry: Entry): Promise<void> {
    if (entry.phase !== 'closing') {
      const playing = entry.phase === 'active'
      entry.phase = 'closing'
      tickets.delete(entry.joinTicket)
      // A removed route can still own a retained reward or command. Only the
      // coordinator's release callback can complete an admitted runtime.
      if (playing) world.closePlay(entry.lease.characterId, entry.lease.sessionEpoch)
      else entry.releaseRuntime()
    }
    entry.closeTask ??= entry.runtimeDone
      .then(async () => {
        await entry.write
        await leases.close(entry.lease, entry.connectionEpoch)
        entries.delete(entry.lease.sessionEpoch)
      })
      .finally(() => {
        entry.closeTask = undefined
      })
    return entry.closeTask
  }

  function retire(entry: Entry) {
    void stop(entry).catch(() => console.error('Viesma play lease cleanup failed'))
  }

  const pendingExpired = (entry: Entry) => world.clock.nowMilliseconds() >= entry.joinUntil
  const authorized = (entry: Entry) => entry.phase === 'active' && Date.now() < entry.authUntil

  async function sweep() {
    if (sweeping) return
    sweeping = true
    try {
      await Promise.all(
        [...entries.values()].map(async (entry) => {
          if (entry.phase === 'closing') {
            if (!entry.closeTask) retire(entry)
            return
          }
          if ((entry.phase !== 'active' && pendingExpired(entry)) || Date.now() >= entry.authUntil) return retire(entry)
          try {
            const session = await sessions.findAuthSessionDetails(entry.authHash)
            if (session?.accountId !== entry.lease.accountId) retire(entry)
          } catch {
            // Keep the locally authorized body until revalidation succeeds or its known expiry.
            // Explicit revocation in this process still closes it immediately.
          }
        })
      )
    } finally {
      sweeping = false
    }
  }

  return {
    async list(accountId: AccountId) {
      return (await characters.listOwned(accountId)).map((summary) => ({ ...summary, className: 'Beginner' as const }))
    },
    async create(accountId: AccountId, name: string, key: string) {
      const characterId = randomUUID() as CharacterId
      const created = await characters.createStarter({ characterId, accountId, displayName: name, normalizedName: key }, () =>
        createStarterCharacter(data, characterId)
      )
      return typeof created === 'string' ? created : { characterId, name, level: created.level, className: 'Beginner' as const }
    },
    async select(accountId: AccountId, authHash: string, characterId: CharacterId): Promise<CharacterSelection | CharacterError> {
      const current = [...entries.values()].find((entry) => entry.lease.accountId === accountId)
      if (current && (current.phase === 'selected' || current.phase === 'joining') && pendingExpired(current)) await stop(current)
      if (entries.size + selecting >= maxPlayEntries) {
        if (!current || !entries.has(current.lease.sessionEpoch)) return 'PLAY_UNAVAILABLE'
        return (await characters.listOwned(accountId)).some((character) => character.characterId === characterId)
          ? 'SESSION_IN_USE'
          : 'CHARACTER_NOT_FOUND'
      }
      selecting++
      try {
        const session = await sessions.findAuthSessionDetails(authHash)
        if (session?.accountId !== accountId) return 'AUTH_REQUIRED'
        const lease = {
          accountId,
          characterId,
          sessionEpoch: randomUUID() as SessionEpoch,
          bootId: world.bootId,
          connectionEpoch: randomUUID(),
        }
        let releaseRuntime!: () => void
        const runtimeDone = new Promise<void>((resolve) => {
          releaseRuntime = resolve
        })
        const entry: Entry = {
          lease,
          authHash,
          authUntil: session.expiresAt.getTime(),
          joinTicket: randomToken(),
          joinUntil: 0,
          phase: 'selected',
          connectionEpoch: lease.connectionEpoch,
          write: Promise.resolve(),
          runtimeDone,
          releaseRuntime,
          play: {
            ...lease,
            authorized: () => authorized(entry),
            update(status, connectionEpoch) {
              entry.connectionEpoch = connectionEpoch
              entry.graceWritePending = false
              entry.write = entry.write
                .then(async () => {
                  if (entry.phase !== 'active') return
                  if (!(await leases.update(lease, status, connectionEpoch))) retire(entry)
                })
                .catch(() => {
                  if (status === 'GRACE' && entry.connectionEpoch === connectionEpoch) entry.graceWritePending = true
                  else retire(entry)
                })
            },
            released() {
              entry.releaseRuntime()
              retire(entry)
            },
          },
        }
        try {
          const result = await leases.acquire(lease)
          if (result !== 'ACQUIRED') return result
        } catch (error) {
          entries.set(lease.sessionEpoch, entry)
          retire(entry)
          throw error
        }
        entry.joinUntil = world.clock.nowMilliseconds() + joinLifetimeMilliseconds
        entries.set(lease.sessionEpoch, entry)
        tickets.set(entry.joinTicket, entry)
        try {
          if ((await sessions.findAuthSessionDetails(authHash))?.accountId !== accountId || entry.phase !== 'selected') {
            await stop(entry)
            return 'AUTH_REQUIRED'
          }
        } catch (error) {
          retire(entry)
          throw error
        }
        return { sessionEpoch: lease.sessionEpoch, joinTicket: entry.joinTicket }
      } finally {
        selecting--
      }
    },
    async end(authHash: string, sessionEpoch: string) {
      const entry = entries.get(sessionEpoch)
      if (entry?.authHash === authHash) await stop(entry)
    },
    revoke(authHash: string) {
      for (const entry of entries.values()) if (entry.authHash === authHash) retire(entry)
    },
    startCleanup() {
      const timer = setInterval(() => void sweep(), revalidateIntervalMilliseconds)
      timer.unref()
      return () => clearInterval(timer)
    },
    async authorize(admission: MapAdmission, authHash: string) {
      if (admission.kind === 'fresh') return undefined
      const continuing = admission.kind !== 'selected' && world.continuationLease(admission.reconnectToken)
      const entry =
        admission.kind === 'selected' ? tickets.get(admission.joinTicket) : continuing ? entries.get(continuing.sessionEpoch) : undefined
      if (!entry || entry.authHash !== authHash) return undefined
      if (admission.kind === 'reconnect') {
        await entry.write
        if (entry.graceWritePending && authorized(entry)) {
          entry.play.update('GRACE', entry.connectionEpoch)
          await entry.write
          if (entry.graceWritePending) throw new Error('Unable to persist reconnect grace')
        }
      }
      const session = await sessions.findAuthSessionDetails(authHash)
      if (session?.accountId !== entry.lease.accountId || !(await leases.isLive(entry.lease))) {
        retire(entry)
        return undefined
      }
      if (admission.kind === 'reconnect' && !(await leases.isLive(entry.lease, entry.connectionEpoch))) return undefined
      if (admission.kind !== 'selected') return authorized(entry) ? { play: entry.play } : undefined
      if (entry.phase !== 'selected' || pendingExpired(entry)) return undefined
      // Claim before awaiting the aggregate. Other sockets cannot claim this ticket again.
      entry.phase = 'joining'
      tickets.delete(admission.joinTicket)
      try {
        const aggregate = await characters.read(entry.lease.characterId, entry.lease.accountId)
        if (aggregate && entry.phase === 'joining' && !pendingExpired(entry) && Date.now() < entry.authUntil) {
          return { play: entry.play, aggregate }
        }
      } catch (error) {
        retire(entry)
        throw error
      }
      retire(entry)
    },
    join(room: MapRuntime, peer: RoomPeer, play: WorldPlayLease, aggregate: CharacterEconomy) {
      const entry = entries.get(play.sessionEpoch)
      if (!entry || entry.phase !== 'joining' || pendingExpired(entry) || Date.now() >= entry.authUntil) return false
      entry.phase = 'active'
      try {
        if (world.join(room, peer, { play, aggregate })) return true
      } catch {
        console.error('Viesma selected character could not join')
      }
      entry.releaseRuntime()
      retire(entry)
      return false
    },
  }
}

export type CharacterPlay = ReturnType<typeof createCharacterPlay>
