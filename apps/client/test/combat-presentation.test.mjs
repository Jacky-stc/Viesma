import { maxCombatDamageEvents, parseCombatDamageBatch } from '@viesma/protocol'
import { expect, test } from 'vitest'
import { createCombatPresentation } from '../src/multiplayer/combat-presentation.ts'

const batch = (serverTick, events, mapInstanceId = 'room') => ({ mapInstanceId, serverTick, events })
const hit = (id, tick, extra = {}) => ({
  id,
  tick,
  targetId: 'old-monster',
  kind: 'monster',
  attackKind: 'melee',
  generation: 1,
  x: 50,
  y: 70,
  amount: 20,
  critical: false,
  ...extra,
})
const monster = (monsterId = 'old-monster', generation = 1, state = 'patrol') => ({ monsterId, generation, state })
const player = (mapEpoch = 0, lifeStartedTick = 0) => ({ characterId: 'hero', mapEpoch, lifeStartedTick })

test('releases confirmed multi-hit feedback on the presentation tick and clears buffered hits on transfer', () => {
  const view = createCombatPresentation()
  const targets = [monster(), monster('second')]
  view.snapshot('room', 10, [], targets)
  view.snapshot('room', 16, [], targets)
  const damage = batch(16, [hit(1, 15), hit(2, 15, { targetId: 'second' })])
  view.receive(damage)
  view.receive(damage)
  expect(view.receivedCount()).toBe(2)
  expect(view.sample(220, 14.99)).toEqual([])
  expect(view.sample(240, 15)).toMatchObject([
    { id: 1, progress: 0 },
    { id: 2, progress: 0 },
  ])
  expect(view.sample(250, 16)).toMatchObject([
    { id: 1, progress: 0.0125 },
    { id: 2, progress: 0.0125 },
  ])
  view.snapshot('room', 19, [], targets)
  view.receive(batch(19, [hit(3, 18)]))
  view.clear()
  expect(view.sample(330, 20)).toEqual([])
})

test('plays an authoritative damage number once, expires it and skips history on a new connection', () => {
  const view = createCombatPresentation()
  view.snapshot('room', 10, [], [monster()])
  view.receive(batch(10, [hit(1, 10)]))
  expect(view.sample(100, 10)).toEqual([])
  view.snapshot('room', 13, [], [monster()])
  const next = batch(13, [hit(2, 12)])
  view.receive(next)
  view.receive(next)
  expect(view.sample(200, 12)).toMatchObject([{ id: 2, progress: 0 }])
  expect(view.sample(600, 13)).toEqual([{ ...hit(2, 12), progress: 0.5 }])
  expect(view.receivedCount()).toBe(1)
  expect(view.sample(1000, 13)).toEqual([])
  view.clear()
  view.snapshot('room', 15, [], [monster('old-monster', 1, 'dead')])
  view.receive(batch(15, [hit(2, 12)]))
  expect(view.sample(1100, 15)).toEqual([])
  expect(view.receivedCount()).toBe(0)
})

test('drops old snapshots and damage after a generation, life or map change', () => {
  const view = createCombatPresentation()
  const playerHit = hit(2, 2, { targetId: 'hero', kind: 'player', lifeStartedTick: 0, mapEpoch: 0 })
  view.snapshot('room', 1, [player()], [monster()])
  view.snapshot('room', 2, [player()], [monster('old-monster', 1, 'dead')])
  view.receive(batch(2, [hit(1, 2), playerHit]))
  expect(view.sample(100, 2).map(({ id }) => id)).toEqual([1, 2])
  view.snapshot('room', 3, [player(1, 3)], [monster('new-monster', 2, 'spawning')])
  view.snapshot('room', 2, [player()], [monster()])
  view.receive(batch(2, [hit(3, 2)]))
  view.receive(batch(3, [hit(3, 3), { ...playerHit, id: 4, tick: 3 }]))
  view.receive(batch(3, [hit(5, 3, { targetId: 'new-monster', generation: 2 })], 'other-room'))
  expect(view.sample(110, 3)).toEqual([])
  view.clear()
  view.snapshot('other-room', 4, [], [])
  expect(view.sample(120, 4)).toEqual([])
})

test('displays a late event from an older patch once at full lifetime', () => {
  const view = createCombatPresentation()
  view.snapshot('room', 10, [], [monster()])
  view.snapshot('room', 40, [], [monster()])
  const delayed = batch(17, [hit(1, 16)])
  expect(view.sample(1000, 37)).toEqual([])
  view.receive(delayed)
  expect(view.sample(1020, 38)).toMatchObject([{ id: 1, tick: 16, progress: 0 }])
  view.receive(delayed)
  expect(view.sample(1420, 40)).toMatchObject([{ id: 1, progress: 0.5 }])
  expect(view.sample(1820, 41)).toEqual([])
  view.receive(delayed)
  expect(view.sample(2000, 42)).toEqual([])
  expect(view.receivedCount()).toBe(1)
})

test('releases each Fire Burst hit once, including lethal and late hits after the original generation is gone', () => {
  const view = createCombatPresentation()
  const fire = (id, tick, extra) => hit(id, tick, { attackKind: 'fire-burst', ...extra })
  const lethal = fire(1, 12, { amount: 7, critical: true })
  const multi = fire(2, 12, { targetId: 'second', amount: 31 })
  const late = fire(3, 14, { amount: 11 })
  view.snapshot('room', 10, [], [monster(), monster('second')])
  view.snapshot('room', 13, [], [monster('old-monster', 1, 'rewardPending'), monster('second')])
  view.receive(batch(13, [lethal, multi]))
  expect(view.sample(100, 11)).toEqual([])
  view.snapshot('room', 16, [], [monster('old-monster', 2, 'spawning')])
  expect(view.sample(110, 12)).toEqual([
    { ...lethal, progress: 0 },
    { ...multi, progress: 0 },
  ])
  view.receive(batch(16, [lethal, multi, late]))
  view.receive(batch(16, [lethal, multi, late]))
  expect(view.sample(210, 16)).toEqual([
    { ...lethal, progress: 100 / 950 },
    { ...multi, progress: 0.125 },
    { ...late, progress: 0 },
  ])
  expect(view.receivedCount()).toBe(3)
  expect(view.sample(1000, 30)).toEqual([
    { ...lethal, progress: 890 / 950 },
    { ...late, progress: 0.9875 },
  ])
  view.clear()
  expect(view.sample(1001, 30)).toEqual([])
})

test('rejects malformed, oversized, unsorted and expired wire events', () => {
  for (const payload of [
    batch(1, [hit(1, 2)]),
    batch(14, [hit(1, 1)]),
    batch(1, [hit(1, 1, { amount: 0 })]),
    batch(1, [hit(1, 1, { generation: 0 })]),
    batch(1, [hit(1, 1, { y: Infinity })]),
    batch(1, [hit(2, 1), hit(1, 1)]),
    batch(
      1,
      Array.from({ length: maxCombatDamageEvents + 1 }, (_, index) => hit(index + 1, 1))
    ),
  ])
    expect(parseCombatDamageBatch(payload)).toBeUndefined()
})
