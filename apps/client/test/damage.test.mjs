import { Texture } from 'pixi.js'
import { expect, test } from 'vitest'
import { createCombatPresentation } from '../src/multiplayer/combat-presentation.ts'
import { compose, damagePool, drawDamageNumber } from '../src/rendering/damage-number-view.ts'
import skin from '../src/rendering/default-gold/manifest.json'
import { animationDefaults, constrainShake, createShake, displayLimit, shakeDefaults } from '../src/rendering/feedback-presets.ts'
test.each(['1', '11', '88', '101', '1111', '8888', '1284', '99999', '1000000', 'MISS', '+528', '-128'])(
  'centers %s on a single baseline',
  (value) => {
    const parts = compose(value)
    expect(parts.length).toBe(value === 'MISS' ? 1 : value.length)
    const last = parts.at(-1)
    expect(last.x + skin.glyphs[last.key].frame.width).toBeCloseTo(-parts[0].x)
    for (const [i, item] of parts.entries()) {
      const g = skin.glyphs[item.key]
      if (/\d/.test(item.key)) expect(item.y + g.frame.height).toBe(0)
      if (i)
        expect(item.x - parts[i - 1].x - skin.glyphs[parts[i - 1].key].frame.width).toBeCloseTo((skin.spacing * skin.referenceHeight) / 36)
    }
  }
)
test('preserves signs, comma descent, zoom and pool ownership', () => {
  expect(
    compose('+1000000', skin, 2, true)
      .map((c) => c.key)
      .join('')
  ).toBe('+1,000,000')
  expect(skin.glyphs[','].bearingY).toBeLessThan(skin.glyphs[','].frame.height)
  expect(skin.glyphs['1'].advance).toBeLessThan(skin.glyphs['8'].advance)
  const pool = damagePool(
    new Map([
      ['default-gold1', Texture.WHITE],
      ['critical-orange1', Texture.WHITE],
    ]),
    () => {}
  )
  const first = pool.take('11')
  for (const zoom of [0.5, 1, 2]) {
    drawDamageNumber(first, 40, 100, 0.4, zoom)
    expect(first.scale.x * zoom * skin.referenceHeight).toBeCloseTo(30)
    expect(first.scale.y).toBe(first.scale.x)
  }
  pool.release(first)
  expect(pool.take('1', animationDefaults.critical)).toBe(first)
  drawDamageNumber(first, 40, 100, 825 / 950)
  expect(first.alpha).toBeCloseTo(0.5)
  pool.destroy()
  expect(Texture.WHITE.destroyed).toBe(false)
  expect(pool.stats().active).toBe(0)
})
test('clips only the stage displacement that would uncover a map edge', () => {
  expect(constrainShake(8, 0, 1800, 1280)).toBe(0)
  expect(constrainShake(-8, -200, 1283, 1280)).toBe(-3)
  expect(constrainShake(8, -200, 1500, 1280)).toBe(8)
  expect(constrainShake(-8, 20, 1260, 1280)).toBe(0)
})
test('bounds directional stacking, disable and expiry', () => {
  const shake = createShake()
  for (let i = 0; i < 12; i++) shake.hit(shakeDefaults.power, 0, -1, 0)
  expect(shake.sample(0)).toEqual({ x: -10, y: 0 })
  expect(shake.sample(250)).toEqual({ x: 0, y: 0 })
  shake.intensity = 0.5
  shake.hit(shakeDefaults.critical, 300)
  expect(shake.sample(300).x).toBe(2)
  shake.enabled = false
  expect(shake.sample(310)).toEqual({ x: 0, y: 0 })
})
test('keeps local critical through overload and same generation despawn', () => {
  const scene = createCombatPresentation()
  const monster = { monsterId: 'a', generation: 1, state: 'patrol' }
  scene.snapshot('room', 0, [], [monster])
  scene.snapshot('room', 1, [], [monster])
  const events = Array.from({ length: 128 }, (_, i) => ({
    id: i + 1,
    tick: 1,
    kind: 'monster',
    generation: 1,
    targetId: 'a',
    attackerId: i ? 'peer' : 'hero',
    attackKind: 'melee',
    critical: !i,
    amount: 1,
    x: 1,
    y: 1,
  }))
  scene.receive({ mapInstanceId: 'room', serverTick: 1, events })
  const hits = scene.sample(10, 1, 'hero')
  expect(hits.length).toBe(displayLimit)
  expect(hits[0].id).toBe(1)
  scene.snapshot('room', 2, [], [{ ...monster, state: 'respawnWait' }])
  expect(scene.sample(910, 2, 'hero')).toHaveLength(1)
  expect(scene.sample(1010, 2, 'hero')).toHaveLength(0)
})

import { createDamageStacks } from '../src/rendering/damage-stack.ts'
import { damageKind } from '../src/rendering/feedback-presets.ts'
test.each([2, 3, 5, 8, 12, 20])('keeps %i hits independent, bounded and zoom invariant', (count) => {
  const stacks = createDamageStacks()
  const pool = damagePool(new Map([['default-gold1', Texture.WHITE]]), () => {})
  const items = Array.from({ length: count }, () => stacks.push(pool.take('1'), 'target:1', 10, 100, 0))
  const next = stacks.push(pool.take('1'), 'target:2', 10, 100, 0)
  for (const zoom of [0.5, 1, 2]) {
    for (const item of items) stacks.draw(item, 150, 0.2, zoom)
    expect(items.filter((i) => i.view.visible)).toHaveLength(Math.min(8, count))
    expect((items.at(-1).view.y - items.at(-2).view.y) * zoom).toBeCloseTo(19)
    expect(items.every((i) => Math.abs((i.view.x - 10) * zoom) <= 4)).toBe(true)
  }
  expect(next.to).toBe(0)
  for (const item of [...items, next]) stacks.remove(item)
  expect(stacks.size()).toBe(0)
  pool.destroy()
})
test('smooth push preserves time and routes confirmed damage', () => {
  expect(damageKind({ kind: 'player', critical: true })).toBe('received')
  expect(damageKind({ kind: 'monster', critical: true })).toBe('critical')
  const pool = damagePool(new Map([['default-gold1', Texture.WHITE]]), () => {})
  const stacks = createDamageStacks()
  const old = stacks.push(pool.take('1'), 'a', 0, 0, 0)
  stacks.push(pool.take('1'), 'a', 0, 0, 100)
  stacks.draw(old, 100, 0.2, 1)
  const initial = old.view.y
  stacks.draw(old, 140, 0.2, 1)
  expect(old.view.y).toBeLessThan(initial)
  expect(old.view.y).toBeGreaterThan(initial - 19)
  stacks.draw(old, 190, 0.2, 1)
  expect(old.view.y).toBeCloseTo(initial - 19)
  expect(old.start).toBe(0)
  pool.destroy()
})

test.each(['received', 'heal'])('%s starts centered at the left of the head at every zoom', (kind) => {
  const preset = animationDefaults[kind]
  const pool = damagePool(new Map([[preset.skin + '1', Texture.WHITE]]), () => {})
  const stacks = createDamageStacks()
  const item = stacks.push(pool.take('1', preset), 'player', 100, 200, 0, 1, kind)
  for (const zoom of [0.5, 1, 2]) {
    stacks.draw(item, 0, 0, zoom)
    expect(item.view.x).toBe(62)
    expect(item.view.y - (item.view.scale.y * item.view.reference) / 2).toBeCloseTo(221)
  }
  pool.destroy()
})
