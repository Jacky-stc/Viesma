import { maxCombatDamageEvents, parseCombatDamageBatch, type CombatDamage, type PublicMonster, type PublicPlayer } from '@viesma/protocol'

import { animationDefaults, damageKind, displayLimit } from '../rendering/feedback-presets'
export const damageDisplayMilliseconds = animationDefaults.normal.lifetime
const lifetime = (event: CombatDamage) => animationDefaults[damageKind(event)].lifetime

interface VisibleDamage {
  readonly event: CombatDamage
  startedAt: number | undefined
}

export function createCombatPresentation() {
  const active: VisibleDamage[] = []
  let room: string | undefined
  let firstTick = -1
  let latestTick = -1
  let latestId = 0
  let receivedCount = 0
  let players = new Map<string, PublicPlayer>()
  let monsters = new Map<string, PublicMonster>()

  function trim(limit: number, localId?: string) {
    if (active.length > limit) {
      const rank = ({ event }: VisibleDamage) =>
        Number(event.critical) + 2 * Number(!!localId && (event.kind === 'player' ? event.targetId : event.attackerId) === localId)
      active.sort((a, b) => rank(a) - rank(b) || a.event.id - b.event.id)
      active.splice(0, active.length - limit)
      active.sort((a, b) => a.event.id - b.event.id)
    }
  }
  function clear() {
    active.length = 0
    players.clear()
    monsters.clear()
    room = undefined
    firstTick = latestTick = -1
    latestId = receivedCount = 0
  }

  function isCurrent(event: CombatDamage) {
    if (event.kind === 'monster') {
      // The server already identified the hit. A delayed impact can play at the recorded origin after its target leaves.
      if (event.attackKind === 'fire-burst') return true
      const monster = monsters.get(event.targetId)
      return monster?.generation === event.generation && monster.state !== 'respawnWait'
    }
    const player = players.get(event.targetId)
    return player?.lifeStartedTick === event.lifeStartedTick && player.mapEpoch === event.mapEpoch
  }

  return {
    snapshot(mapInstanceId: string, tick: number, publicPlayers: readonly PublicPlayer[], publicMonsters: readonly PublicMonster[]) {
      if (room !== undefined && room !== mapInstanceId) return
      if (tick <= latestTick) return
      room = mapInstanceId
      if (firstTick === -1) firstTick = tick
      latestTick = tick
      players = new Map(publicPlayers.map((player) => [player.characterId, player]))
      monsters = new Map(publicMonsters.map((monster) => [monster.monsterId, monster]))
      for (let index = active.length - 1; index >= 0; index--) {
        const effect = active[index]
        if (
          effect &&
          !isCurrent(effect.event) &&
          !(
            effect.startedAt !== undefined &&
            effect.event.kind === 'monster' &&
            monsters.get(effect.event.targetId)?.generation === effect.event.generation
          )
        )
          active.splice(index, 1)
      }
    },
    receive(payload: unknown, localId?: string) {
      const batch = parseCombatDamageBatch(payload)
      if (!batch || batch.mapInstanceId !== room || batch.serverTick > latestTick) return
      for (const event of batch.events) {
        if (event.id <= latestId) continue
        latestId = event.id
        if (event.tick <= firstTick || !isCurrent(event)) continue
        active.push({ event, startedAt: undefined })
        receivedCount++
      }
      trim(maxCombatDamageEvents, localId)
    },
    sample(now: number, presentationTick: number, localId?: string) {
      for (let index = active.length - 1; index >= 0; index--) {
        const effect = active[index]
        if (!effect) continue
        if (effect.startedAt === undefined && presentationTick >= effect.event.tick) effect.startedAt = now
        if (effect.startedAt !== undefined && now - effect.startedAt >= lifetime(effect.event)) active.splice(index, 1)
      }
      trim(displayLimit, localId)
      return active.flatMap(({ event, startedAt }) =>
        startedAt === undefined ? [] : [{ ...event, progress: (now - startedAt) / lifetime(event) }]
      )
    },
    receivedCount: () => receivedCount,
    clear,
  }
}
