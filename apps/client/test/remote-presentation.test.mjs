import { initialFireBurstBalance, initialPlayerAttackBalance } from '@viesma/game-data'
import { expect, test } from 'vitest'
import { createCombatPresentation } from '../src/multiplayer/combat-presentation.ts'
import { createRemotePresentation } from '../src/multiplayer/remote-presentation.ts'
import { attackFrameAt, attackTimings } from '../src/rendering/character-preview.ts'
import { staffCandidateTiming } from '../src/rendering/staff-cast-preview.ts'

const source = { mapInstanceId: 'instance', mapId: 'm1', connectionEpoch: 'connection-1', mapEpoch: 0 }
const runner = (x, fields = {}) => ({
  characterId: 'peer',
  x,
  y: 800,
  state: 'run',
  facing: 'right',
  mapEpoch: 0,
  lifeStartedTick: 0,
  hp: 50,
  maxHp: 50,
  attackStartedTick: null,
  attackKind: null,
  ...fields,
})
const slime = (x, hp = 71) => ({
  monsterId: 'slime-1',
  generation: 1,
  archetypeId: 'slime',
  x,
  y: 896,
  state: 'patrol',
  facing: 'right',
  hp,
  maxHp: 71,
})
const peerAt = (view, milliseconds) => view.sample(milliseconds).peers.get('peer')

const attacking = (attackStartedTick, facing = 'left') => runner(0, { state: 'attack', attackStartedTick, attackKind: 'melee', facing })
const tickMs = 1000 / 30

test.each([
  ['melee', initialPlayerAttackBalance, attackTimings.B],
  ['fire-burst', initialFireBurstBalance, staffCandidateTiming],
])('samples the authoritative %s strike on the feedback tick despite delayed first feedback', (attackKind, balance, timing) => {
  const view = createRemotePresentation()
  const feedback = createCombatPresentation()
  const target = slime(25)
  const accepted = 33
  const hit = accepted + balance.windupTicks
  for (const tick of [30, 33, 36, 39]) {
    const players = [tick < accepted ? runner(0) : { ...attacking(accepted), attackKind }]
    view.receive(source, tick, tick * tickMs, players, [target])
    feedback.snapshot(source.mapInstanceId, tick, players, [target])
  }
  expect(attackFrameAt(hit - accepted - 0.01, timing, false)).toBe(0)
  expect(attackFrameAt(hit - accepted, timing, false)).toBe(1)
  expect(attackFrameAt(hit - accepted + timing[1], timing, false)).toBe(2)
  const now = 41.1 * tickMs
  feedback.receive({
    mapInstanceId: source.mapInstanceId,
    serverTick: 39,
    events: [
      {
        id: 1,
        tick: hit,
        kind: 'monster',
        attackKind,
        targetId: target.monsterId,
        generation: 1,
        x: 25,
        y: 896,
        amount: 10,
        critical: false,
      },
    ],
  })
  const sample = view.sample(now)
  expect(sample.tick).toBeCloseTo(38.1)
  const { attackElapsedTicks } = sample.peers.get('peer')
  expect(attackElapsedTicks).toBeCloseTo(5.1)
  expect(attackFrameAt(attackElapsedTicks, timing, false)).toBe(1)
  expect(feedback.sample(now, sample.tick)).toMatchObject([{ id: 1, tick: hit, progress: 0 }])
})

test.each([
  [106, 1],
  [109, 2],
])('reconstructs a first snapshot at tick %s in F%s after missing patches', (tick, frame) => {
  const view = createRemotePresentation()
  view.receive(source, 100, 100 * tickMs, [runner(0)], [])
  view.receive(source, tick, (tick + 1) * tickMs, [attacking(102)], [])
  const { tick: presentationTick, peers } = view.sample((tick + 4.1) * tickMs)
  const sample = peers.get('peer')
  expect(sample).toMatchObject({ state: 'attack', facing: 'left' })
  expect(sample.attackElapsedTicks).toBeCloseTo(presentationTick - 102)
  expect(attackFrameAt(sample.attackElapsedTicks, attackTimings.B, false)).toBe(frame)
})

test('samples the boundary between snapshots, expires recovery and uses a fresh start for the next swing', () => {
  const view = createRemotePresentation()
  const at = (tick) => peerAt(view, (tick + 3.01) * tickMs)
  view.receive(source, 99, 99 * tickMs, [runner(0)], [])
  view.receive(source, 102, 102 * tickMs, [attacking(100)], [])
  expect(at(99)).toMatchObject({ state: 'run', facing: 'right' })
  expect(at(100)).toMatchObject({ state: 'attack', facing: 'left' })
  view.receive(source, 105, 105 * tickMs, [attacking(100)], [])
  view.receive(source, 111, 111 * tickMs, [attacking(100)], [])
  expect(at(113).attackElapsedTicks).toBeCloseTo(13.01)
  expect(at(114)).toMatchObject({ state: 'idle' })
  view.receive(source, 117, 117 * tickMs, [runner(0)], [])
  view.receive(source, 120, 120 * tickMs, [attacking(118, 'right')], [])
  expect(at(118)).toMatchObject({ state: 'attack', facing: 'right' })
  expect(at(118).attackElapsedTicks).toBeCloseTo(0.01)

  view.receive(source, 123, 123 * tickMs, [runner(0, { state: 'hurt' })], [])
  expect(at(123)).toMatchObject({ state: 'hurt' })
  view.receive(source, 126, 126 * tickMs, [runner(0, { state: 'death' })], [])
  expect(at(125)).toMatchObject({ state: 'death' })
  view.receive(source, 129, 129 * tickMs, [runner(0, { state: 'idle', lifeStartedTick: 129 })], [])
  expect(at(129).attackElapsedTicks).toBeUndefined()
  view.receive(source, 132, 132 * tickMs, [attacking(131)], [])
  view.receive(source, 135, 135 * tickMs, [], [])
  expect(at(135)).toBeUndefined()
  view.receive({ ...source, mapEpoch: 1 }, 138, 138 * tickMs, [runner(0, { mapEpoch: 1 })], [])
  expect(at(138).attackElapsedTicks).toBeUndefined()
})

test.each([
  [106, 1],
  [109, 2],
])('reconstructs remote Fire Burst at tick %s in F%s and clears it on hurt', (tick, index) => {
  const view = createRemotePresentation()
  view.receive(source, 100, 100 * tickMs, [runner(0)], [])
  view.receive(source, tick, tick * tickMs, [{ ...attacking(102), attackKind: 'fire-burst' }], [])
  const sample = peerAt(view, (tick + 3.1) * tickMs)
  expect(sample).toMatchObject({ state: 'attack', attackKind: 'fire-burst', facing: 'left' })
  expect(attackFrameAt(sample.attackElapsedTicks, staffCandidateTiming, false)).toBe(index)
  view.receive(source, tick + 3, (tick + 3) * tickMs, [runner(0, { state: 'hurt' })], [])
  expect(peerAt(view, (tick + 6.1) * tickMs)).toMatchObject({ state: 'hurt' })
  expect(peerAt(view, (tick + 6.1) * tickMs).attackKind).toBeUndefined()
})

test('skips Fire Burst recovery across a render gap and presents delayed damage without restarting the cast', () => {
  const view = createRemotePresentation()
  const feedback = createCombatPresentation()
  const target = slime(25)
  const cast = { ...attacking(102), attackKind: 'fire-burst' }
  function receive(tick, player) {
    view.receive(source, tick, tick * tickMs, [player], [target])
    feedback.snapshot(source.mapInstanceId, tick, [player], [target])
  }

  receive(102, cast)
  receive(105, cast)
  receive(108, cast)
  const active = view.sample(110 * tickMs)
  expect(attackFrameAt(active.peers.get('peer').attackElapsedTicks, staffCandidateTiming, false)).toBe(1)
  expect(feedback.sample(110 * tickMs, active.tick)).toEqual([])

  receive(111, cast)
  receive(114, cast)
  // The next draw is past tick 116, while the latest snapshot still contains the cast.
  const now = 119.5 * tickMs
  const completed = view.sample(now)
  expect(completed.tick).toBeCloseTo(116.5)
  expect(completed.peers.get('peer')).toMatchObject({ state: 'idle' })
  expect(completed.peers.get('peer').attackKind).toBeUndefined()

  const delayed = {
    mapInstanceId: source.mapInstanceId,
    serverTick: 108,
    events: [
      {
        id: 1,
        tick: 106,
        kind: 'monster',
        attackKind: 'fire-burst',
        targetId: target.monsterId,
        generation: 1,
        x: target.x,
        y: target.y,
        amount: 10,
        critical: false,
      },
    ],
  }
  feedback.receive(delayed)
  feedback.receive(delayed)
  expect(feedback.sample(now, completed.tick)).toMatchObject([{ id: 1, progress: 0 }])
  expect(feedback.receivedCount()).toBe(1)
  expect(peerAt(view, now + tickMs).attackKind).toBeUndefined()
})

test('interpolates presentation in server ticks without changing the authoritative samples', () => {
  const view = createRemotePresentation()
  const first = Object.freeze(runner(0, { state: 'idle' }))
  const latest = Object.freeze(runner(12, { y: 812, hp: 40 }))
  view.receive(source, 0, 1000, [first], [slime(465)])
  expect(peerAt(view, 1050)).toMatchObject({ position: { x: 0, y: 800 }, mode: 'hold' })
  view.receive(source, 3, 1100, [latest], [slime(471, 35)])
  const { peers, monsters } = view.sample(1150)
  expect(peers.get('peer')).toMatchObject({ position: { x: 6, y: 806 }, visualTick: 1.5, mode: 'interpolate', state: 'idle' })
  expect(monsters.get('slime-1')).toMatchObject({ position: { x: 468, y: 896 }, visualTick: 1.5, generation: 1 })
  expect(latest).toMatchObject({ x: 12, y: 812, hp: 40 })
  expect(peerAt(view, 1201)).toMatchObject({ state: 'run' })
})

test('tolerates jitter and one missing patch, rejecting stale and duplicate data', () => {
  const view = createRemotePresentation()
  view.receive(source, 30, 1000, [runner(0)], [])
  view.receive(source, 33, 1130, [runner(12)], [])
  expect(peerAt(view, 1150).position.x).toBeCloseTo(6)
  expect(view.receive(source, 33, 1160, [], [])).toBe(false)
  expect(view.receive(source, 32, 1170, [runner(999)], [])).toBe(false)
  view.receive(source, 39, 1325, [runner(36)], [])
  expect(peerAt(view, 1350).position.x).toBeCloseTo(30)
  expect(peerAt(view, 1340).position.x).toBeCloseTo(30)
  expect(view.diagnostics()).toMatchObject({ clockSamples: 3, players: [['peer', 3]] })
})

test('caps stall extrapolation at one interval and holds monsters at the last authority position', () => {
  const view = createRemotePresentation()
  view.receive(source, 0, 1000, [runner(0)], [slime(465)])
  view.receive(source, 3, 1100, [runner(12)], [slime(471)])
  const extrapolating = peerAt(view, 1250)
  expect(extrapolating).toMatchObject({ position: { y: 800 }, mode: 'extrapolate' })
  expect(extrapolating.position.x).toBeCloseTo(18)
  expect(extrapolating.visualTick).toBeCloseTo(4.5)
  const stalled = peerAt(view, 10000)
  expect(stalled).toMatchObject({ position: { x: 24, y: 800 }, visualTick: 6, mode: 'hold' })
  expect(peerAt(view, 15000)).toEqual(stalled)
  expect(view.sample(15000).monsters.get('slime-1').position.x).toBe(471)
  view.receive(source, 15, 15010, [runner(42)], [slime(495)])
  expect(peerAt(view, 15010)).toMatchObject({ position: { x: 42, y: 800 }, visualTick: 15, mode: 'hold' })
  expect(view.sample(15010).monsters.get('slime-1').position.x).toBe(495)
})

test.each([
  ['teleport displacement', runner(3000)],
  ['remote map epoch', runner(12, { mapEpoch: 1 })],
  ['new life', runner(12, { lifeStartedTick: 3 })],
  ['death', runner(12, { state: 'death', hp: 0 })],
])('snaps across %s and never extrapolates a discontinuity', (_label, after) => {
  const view = createRemotePresentation()
  view.receive(source, 0, 1000, [runner(0)], [])
  view.receive(source, 3, 1100, [after], [])
  expect(peerAt(view, 1101)).toMatchObject({ position: { x: after.x, y: after.y }, mode: 'hold', visualTick: 3 })
  expect(peerAt(view, 1350).position.x).toBe(after.x)
})

test.each([{ connectionEpoch: 'new-connection' }, { mapInstanceId: 'new-instance' }, { mapId: 'village' }, { mapEpoch: 1 }])(
  'resets the full buffer for a new source %o even when server ticks restart',
  (change) => {
    const view = createRemotePresentation()
    view.receive(source, 9, 1000, [runner(100)], [slime(465)])
    view.receive(source, 12, 1100, [runner(112)], [slime(471)])
    expect(view.receive({ ...source, ...change }, 1, 1200, [runner(30)], [])).toBe(true)
    expect(peerAt(view, 1200)).toMatchObject({ position: { x: 30, y: 800 }, visualTick: 1 })
    expect(view.diagnostics()).toEqual({ clockSamples: 1, players: [['peer', 1]], monsters: [] })
  }
)

test('bounds history and clears removed or rejoining entities and disposed rooms', () => {
  const view = createRemotePresentation()
  for (let index = 0; index < 40; index++) {
    view.receive(source, index * 3, index * 100, [runner(index * 12)], [slime(465 + index)])
  }
  expect(view.diagnostics()).toEqual({ clockSamples: 8, players: [['peer', 8]], monsters: [['slime-1', 8]] })
  view.receive(source, 120, 4000, [], [slime(505)])
  expect(view.sample(4000).peers.size).toBe(0)
  expect(view.sample(4000).monsters.size).toBe(1)
  view.receive(source, 123, 4100, [runner(12, { characterId: 'new-peer' })], [])
  expect(view.sample(4100).monsters.size).toBe(0)
  expect(view.sample(4100).peers.get('new-peer').position.x).toBe(12)
  view.receive(source, 126, 4200, [runner(88)], [])
  expect(peerAt(view, 4200).position.x).toBe(88)
  view.clear()
  expect(view.sample(5000)).toEqual({ tick: -3, peers: new Map(), monsters: new Map() })
  expect(view.diagnostics()).toEqual({ clockSamples: 0, players: [], monsters: [] })
})

test('takes corpse and respawn from snapshots without blending across generations or replaying a stale transition', () => {
  const view = createRemotePresentation()
  const pending = { ...slime(470, 0), state: 'rewardPending' }
  const corpse = { ...pending, state: 'dead' }
  const respawn = { ...slime(465), monsterId: 'slime-2', generation: 2, state: 'spawning' }
  view.receive(source, 10, 1000, [], [pending])
  expect(view.sample(1000).monsters.get('slime-1').state).toBe('rewardPending')
  view.receive(source, 13, 1100, [], [corpse])
  expect(view.sample(1100).monsters.get('slime-1').state).toBe('dead')
  expect(view.receive(source, 13, 1101, [], [pending])).toBe(false)
  view.receive(source, 43, 2100, [], [{ ...corpse, state: 'respawnWait' }])
  expect(view.sample(2100).monsters.get('slime-1').state).toBe('respawnWait')
  view.receive(source, 343, 12100, [], [respawn])
  expect(view.receive(source, 342, 12101, [], [corpse])).toBe(false)
  expect([...view.sample(12101).monsters.entries()]).toEqual([['slime-2', expect.objectContaining({ state: 'spawning', generation: 2 })]])
})
