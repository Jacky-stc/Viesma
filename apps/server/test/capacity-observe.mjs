import { initialFireBurstBalance } from '@viesma/game-data'
import {
  movementCheckpointMessage,
  ownerGroundLootMessage,
  ownerInventoryMessage,
  ownerLootCommandResultMessage,
  ownerProgressionMessage,
} from '@viesma/protocol'
import { createFixedTickDriver as fixedDriver, step as simulationStep } from '@viesma/simulation'
import { registerHooks } from 'node:module'
import { createHistogram, performance } from 'node:perf_hooks'
import process from 'node:process'
import { URL } from 'node:url'
import { observeSeats } from './capacity-seats.mjs'

export * from '@viesma/simulation'

const observerUrl = import.meta.url
const runtimeModules = new Set(['world-coordinator', 'map-runtime'].map((name) => new URL(`../dist/runtime/${name}.js`, observerUrl).href))
let observer

export function installObserver(value) {
  observer = value
  return registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@viesma/simulation' && runtimeModules.has(context.parentURL)) {
        return { url: observerUrl, shortCircuit: true }
      }
      return nextResolve(specifier, context)
    },
  })
}

export function record(histogram, milliseconds) {
  histogram.record(Math.max(1, Math.round(milliseconds * 1e6)))
}

export function distribution(histogram) {
  if (!histogram.count) return { count: 0 }
  return {
    count: histogram.count,
    p50: histogram.percentile(50) / 1e6,
    p95: histogram.percentile(95) / 1e6,
    p99: histogram.percentile(99) / 1e6,
    max: histogram.max / 1e6,
  }
}

export function counters() {
  return Object.create(null)
}

export function count(target, name, by = 1) {
  target[name] = (target[name] ?? 0) + by
}

export const privateMessages = new Set([
  movementCheckpointMessage,
  ownerGroundLootMessage,
  ownerInventoryMessage,
  ownerLootCommandResultMessage,
  ownerProgressionMessage,
])

export function privateStamp(type, payload) {
  if (type === movementCheckpointMessage) return payload.serverTick
  if (type === ownerGroundLootMessage) return payload.privateRevision
  if (type === ownerLootCommandResultMessage) return JSON.stringify([payload.requestId, payload.code])
  return payload.characterVersion
}

export function matchesOwner(binding, payload) {
  return (
    !!binding &&
    payload.characterId === binding.characterId &&
    payload.mapEpoch === binding.mapEpoch &&
    payload.connectionEpoch === binding.connectionEpoch
  )
}

export function observePrivateWrite(route, type, payload, worldTick) {
  const messages = route.messages.get(type) ?? []
  if (messages.length === 16) messages.shift()
  messages.push({ stamp: privateStamp(type, payload), worldTick })
  route.messages.set(type, messages)
}

export function findAuthorizedInFlight(route, { type, stamp }) {
  if (route?.revokedAt === undefined) return
  return route.messages.get(type)?.find((message) => message.stamp === stamp && message.worldTick < route.revokedAt)
}

export function createFixedTickDriver(clock, onTick, initialTick) {
  const origin = clock.nowMilliseconds()
  let previousTick = initialTick
  let previousWake
  const driver = fixedDriver(
    clock,
    (frame) => {
      const started = performance.now()
      const simulationBefore = observer.wake?.simulationMs
      const hitsBefore = observer.wake?.fireBurstHits
      onTick(frame)
      const finished = performance.now()
      if (observer.measuring) {
        record(observer.tick, finished - started)
        record(observer.drift, clock.nowMilliseconds() - origin - ((frame.tick - initialTick) * 1000) / 30)
        if (observer.wake) {
          const duration = finished - started
          observer.wake.maxTickMs = Math.max(observer.wake.maxTickMs, duration)
          observer.wake.ticks.push({ startOffsetMs: started - observer.wake.start, duration })
          record(observer.simulation, observer.wake.simulationMs - simulationBefore)
          observer.fireBurstPeakHits = Math.max(observer.fireBurstPeakHits, observer.wake.fireBurstHits - hitsBefore)
        }
      }
      observer.latestTick = frame.tick
    },
    initialTick
  )
  return {
    advance() {
      const start = clock.nowMilliseconds()
      if (observer.measuring && observer.diagnostics) {
        observer.wake = {
          start,
          nextTickDue: origin + ((previousTick + 1 - initialTick) * 1000) / 30,
          maxTickMs: 0,
          simulationMs: 0,
          fireBurstHits: 0,
          ticks: [],
          cpu: process.cpuUsage(),
        }
      }
      const result = driver.advance()
      if (observer.wake) {
        const evidence = Object.assign(observer.wake, result, {
          end: performance.now(),
          patch: observer.patchSinceWake,
        })
        observer.patchSinceWake = { calls: 0, totalMs: 0, maxMs: 0 }
        if (result.backlogTicks > 0 && !previousWake?.backlogTicks) observer.backlogWake(evidence, previousWake)
        previousWake = evidence
        observer.wake = undefined
      }
      previousTick = result.tick
      if (observer.measuring) {
        observer.backlogPeak = Math.max(observer.backlogPeak, result.backlogTicks)
        observer.maxSteps = Math.max(observer.maxSteps, result.steps)
        count(observer.wakes, result.steps)
      }
      return result
    },
  }
}

export function observeCombat(before, after, events, room, incident) {
  let live = 0
  for (const monster of after.monsters) {
    if (monster.hp > 0) live++
    const { spawnId } = monster.spawn
    const previous = room.generations.get(spawnId)
    if (previous !== undefined && monster.generation > previous) count(room.events, 'monsterRespawns')
    room.generations.set(spawnId, monster.generation)
    if (monster.behavior.kind === 'dead' && monster.behavior.startedAt === room.tick) {
      count(room.events, 'monsterDeathsCompleted')
    }
  }
  room.liveMonsters = live
  room.monsters = after.monsters.length
  for (const event of events) {
    count(room.events, event.kind)
    if (
      event.kind === 'monsterDamaged' &&
      !after.monsters.some(({ monsterId, encounterId }) => monsterId === event.monsterId && encounterId === event.encounterId)
    ) {
      incident('stale monster generation received damage')
    }
    if (event.kind === 'playerDamaged') {
      const attacker = after.monsters.find(
        ({ monsterId, encounterId }) => monsterId === event.monsterId && encounterId === event.encounterId
      )
      const target = attacker?.behavior.action?.target
      if (
        target?.characterId !== event.characterId ||
        !after.players.some(
          ({ characterId, lifeStartedTick }) => characterId === target.characterId && lifeStartedTick === target.lifeStartedTick
        )
      ) {
        incident('stale player life received damage')
      }
    }
  }
  for (const player of after.players) {
    if (player.lastAttackStartedTick === room.tick) count(room.events, 'attacksStarted')
    if (player.physics.velocity.y < 0 && before.players.find(({ characterId }) => characterId === player.characterId)?.physics.grounded) {
      count(room.events, 'upwardLaunches')
    }
  }
}

export function step(state, commands, dt, context) {
  const start = observer.wake && performance.now()
  const result = simulationStep(state, commands, dt, context)
  if (observer.wake) {
    observer.wake.simulationMs += performance.now() - start
    observer.wake.fireBurstHits += result.events.filter(
      ({ kind, attackKind }) => kind === 'monsterDamaged' && attackKind === 'fire-burst'
    ).length
  }
  const room = observer.rooms.get(state.map.mapInstanceId)
  room.tick = context.tick
  observeCombat(state.map, result.state.map, result.events, room, observer.incident)
  if (observer.fireBurst) observeFireBurst(state.map, result, commands, context, room, observer.incident)
  for (const event of result.events) {
    if (event.kind === 'monsterDeathClaimed') observer.audit.deathClaimed(event.intent.claim, room)
  }
  return result
}

function observeFireBurst(before, { state, events }, commands, { tick, playerVitalEffects }, room, incident) {
  const current = new Map(state.map.players.map((player) => [player.characterId, player]))
  const requested = new Map(commands.filter((command) => command.fireBurstPressed).map((command) => [command.characterId, command]))
  for (const previous of before.players) {
    const player = current.get(previous.characterId)
    if (player.vitals.mp < 0) incident('Negative MP')
    const command = requested.get(previous.characterId)
    const started = command && !command.attackPressed && player.lastAttackStartedTick === tick
    if (command) count(room.events, started ? 'fireBurstApplied' : 'fireBurstRejected')
    if (started) {
      count(room.events, 'fireBurstAccepted')
      room.casters.add(player.characterId)
      if (before.mapId === 'village') incident('Fire Burst accepted in Village')
    }
    if (
      previous.lifeStartedTick === player.lifeStartedTick &&
      !playerVitalEffects?.some((effect) => effect.characterId === player.characterId)
    ) {
      const cost = started ? initialFireBurstBalance.mpCost : 0
      if (previous.vitals.mp - player.vitals.mp !== cost) incident('Unexpected MP delta from combat input')
    }
  }
  const targets = new Map()
  const struckMonsters = new Set()
  const oldPlayers = new Map(before.players.map((player) => [player.characterId, player]))
  for (const event of events) {
    if (event.kind !== 'monsterDamaged' || event.attackKind !== 'fire-burst') continue
    const swing = oldPlayers.get(event.characterId)?.action.swing
    if (event.attackId !== swing?.attackId || tick - swing.acceptedTick !== initialFireBurstBalance.windupTicks) {
      incident('Fire Burst damage without a matching active cast')
    }
    const hit = targets.get(event.attackId) ?? new Set()
    if (hit.has(event.encounterId)) incident('Duplicate Fire Burst damage')
    hit.add(event.encounterId)
    targets.set(event.attackId, hit)
    count(room.events, 'fireBurstHits')
    count(room.events, 'fireBurstEffectiveDamage', event.effectiveDamage)
    struckMonsters.add(event.monsterId)
    if (event.lethal) count(room.events, 'fireBurstLethal')
  }
  for (const hit of targets.values()) {
    if (hit.size > initialFireBurstBalance.maxTargets) incident('Fire Burst exceeded the target cap')
    count(room.events, `fireBurstTargets:${hit.size}`)
  }
  for (const id of struckMonsters) {
    const prior = before.monsters.find(({ monsterId }) => monsterId === id)?.hitstunUntilTick
    const deadline = state.map.monsters.find(({ monsterId }) => monsterId === id)?.hitstunUntilTick
    if (prior > tick && deadline > prior) count(room.events, 'fireBurstHitstunRefreshes')
  }
}

export function createRoomMetrics(runtime, incident) {
  return Object.assign(observeSeats(runtime, incident), {
    roomId: runtime.roomId,
    mapId: runtime.map.id,
    tickCost: createHistogram(),
    patchCost: createHistogram(),
    generations: new Map(),
    events: counters(),
    casters: new Set(),
    input: counters(),
    network: counters(),
    liveMonsters: 0,
    monsters: 0,
    inputDepth: 0,
    queuedInputs: 0,
    queuedInputsPeak: 0,
    bufferedPeak: 0,
  })
}
