import { Container, Rectangle, Texture, TextureSource } from 'pixi.js'
import { expect, test, vi } from 'vitest'
import { createCombatPresentation } from '../src/multiplayer/combat-presentation.ts'
import { createAtlasScope } from '../src/rendering/assets/atlas-scope.ts'
import { indexSprites } from '../src/rendering/assets/catalog.ts'
import { createStaffFireImpactView, selectStaffImpactTargets, staffImpactFrameAt } from '../src/rendering/staff-fire-impact.ts'
import { loadProjectAssets } from '../tools/asset-project.ts'

function monster(x, y, state = 'patrol', generation = 1) {
  return Object.freeze({ position: Object.freeze({ x, y: y + 12 }), hp: 37, state, generation })
}

test('selects the nearest living targets in the facing area, with solid occlusion and stable ties', () => {
  const center = { x: 100, y: 100 }
  const monsters = new Map([
    ['tie-z', monster(102, 140)],
    ['back', monster(98, 100)],
    ['near', monster(110, 100, 'attack')],
    ['tie-a', monster(102, 60)],
    ['far', monster(340, 100)],
    ['out-x', monster(341, 100)],
    ['out-y', monster(105, 141)],
    ['high', monster(105, 59)],
    ['dead', monster(101, 100, 'dead')],
    ['dying', monster(101, 100, 'rewardPending')],
    ['gone', monster(101, 100, 'respawnWait')],
    ['blocked', monster(105, 115)],
  ])
  const solid = { id: 'solid', kind: 'solid', bounds: { origin: { x: 102, y: 104 }, width: 3, height: 8 } }
  const targets = (facing, colliders = [solid], entries = monsters) =>
    selectStaffImpactTargets(center, facing, entries, colliders).map(({ targetId, x, y }) => [targetId, x, y])

  expect(targets('right')).toEqual([
    ['near', 110, 100],
    ['tie-a', 102, 60],
    ['tie-z', 102, 140],
  ])
  expect(targets('right', [solid], new Map([...monsters].reverse()))).toEqual(targets('right'))
  expect(targets('right', [])).toEqual([
    ['near', 110, 100],
    ['blocked', 105, 115],
    ['tie-a', 102, 60],
  ])
  expect(targets('left')).toEqual([['back', 98, 100]])
  expect(targets('right', [], new Map([...monsters].filter(([id]) => id.startsWith('far') || id.startsWith('out'))))).toEqual([
    ['far', 340, 100],
  ])
  expect(selectStaffImpactTargets(center, 'right', undefined, [])).toEqual([])
})

test('uses the six one-shot frame durations at 30 Hz', () => {
  expect(Array.from({ length: 16 }, (_, tick) => staffImpactFrameAt(tick))).toEqual([0, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 5, -1])
})

test('moves each impact with its original target and leaves the damage number at the hit position', async () => {
  const sprites = indexSprites(loadProjectAssets(false, true).catalog)
  const { sprite, atlas } = sprites.get('fire-impact-01')
  const source = new TextureSource({ width: atlas.width, height: atlas.height })
  const frames = new Map()
  const destroySource = vi.fn(() => {
    for (const texture of frames.values()) texture.destroy()
    source.destroy()
  })
  const load = vi.fn(async () => ({
    frame(rect) {
      if (!frames.has(rect)) frames.set(rect, new Texture({ source, frame: new Rectangle(rect.x, rect.y, rect.width, rect.height) }))
      return frames.get(rect)
    },
    destroy: destroySource,
  }))
  const assets = createAtlasScope(sprites, '/', load)
  const damageLayer = new Container()
  const { damagePool } = await import('../src/rendering/damage-number-view.ts')

  const pool = damagePool(new Map(['1', '0'].map((k) => ['default-gold' + k, Texture.WHITE])), () => {})
  const view = createStaffFireImpactView(assets, sprite, damageLayer, pool)
  const combat = createCombatPresentation()
  const monsters = new Map([
    ['a', monster(110, 100)],
    ['b', monster(130, 113)],
  ])
  const targets = () => selectStaffImpactTargets({ x: 100, y: 100 }, 'right', monsters, [])
  try {
    view.prepare()
    await vi.waitFor(() => expect(assets.textureAt(sprite.id, 'impact', 0)).toBeDefined())
    view.spawnPreview(targets(), 10)
    view.draw(10, monsters)
    const [first, second] = view.root.children
    const [number, secondNumber] = damageLayer.children
    expect(first.texture).toBe(second.texture)
    expect(first.anchor).toMatchObject({ x: 0.5, y: 0.5 })
    expect(first.width).toBe(100)
    expect(first.height).toBe(100)
    expect(view.diagnostics()).toEqual([
      { targetId: 'a', x: 110, y: 100, frame: 0, damage: '預覽 100' },
      { targetId: 'b', x: 130, y: 113, frame: 0, damage: '預覽 100' },
    ])

    monsters.set('a', monster(120, 150))
    monsters.set('b', monster(125, 98))
    view.draw(17, monsters)
    expect(first.position).toMatchObject({ x: 120, y: 150 })
    expect(second.position).toMatchObject({ x: 125, y: 98 })
    expect(first.texture).toBe(assets.textureAt(sprite.id, 'impact', 3))
    expect(second.texture).toBe(first.texture)
    expect(number.position.x).toBe(110)
    expect(number.position.y).toBeLessThan(78)
    expect(secondNumber.position.x).toBe(130)
    expect(secondNumber.position.y).toBeLessThan(91)

    monsters.set('a', monster(152, 121, 'spawning', 2))
    monsters.delete('b')
    view.draw(19, monsters)
    expect(first.position).toMatchObject({ x: 120, y: 150 })
    expect(second.position).toMatchObject({ x: 125, y: 98 })
    monsters.set('b', monster(140, 120))
    view.draw(24, monsters)
    expect(first.position).toMatchObject({ x: 120, y: 150 })
    expect(second.position).toMatchObject({ x: 125, y: 98 })
    expect(first.texture).toBe(assets.textureAt(sprite.id, 'impact', 5))
    expect(second.texture).toBe(first.texture)
    view.draw(25, monsters)
    expect(view.root.children).toHaveLength(0)
    expect(damageLayer.children).toHaveLength(2)
    expect(number.alpha).toBe(1)
    view.draw(34, monsters)
    expect(damageLayer.children).toHaveLength(0)
    expect(monsters.get('a').hp).toBe(37)
    expect(monsters.get('b').hp).toBe(37)
    expect(combat.receivedCount()).toBe(0)

    view.spawnPreview(targets(), 35)
    view.draw(35, monsters)
    view.clear()
    expect(view.root.children).toHaveLength(0)
    expect(damageLayer.children).toHaveLength(0)
    expect(destroySource).not.toHaveBeenCalled()
    expect(load).toHaveBeenCalledOnce()
    view.spawnHit({ id: 17, targetId: 'a', generation: 1, x: 250, y: 200 }, 38)
    view.draw(38, monsters)
    expect(view.diagnostics()).toEqual([{ id: 17, targetId: 'a', x: 250, y: 188, frame: 0 }])
    view.spawnHit({ id: 18, targetId: 'b', generation: 1, x: 200, y: 197 }, 42)
    view.draw(42, monsters)
    expect(view.diagnostics()).toEqual([
      { id: 17, targetId: 'a', x: 250, y: 188, frame: 2 },
      { id: 18, targetId: 'b', x: 140, y: 120, frame: 0 },
    ])
    expect(damageLayer.children).toHaveLength(0)
    view.draw(52, monsters)
    expect(view.diagnostics()).toMatchObject([
      { id: 17, frame: 5 },
      { id: 18, frame: 4 },
    ])
    view.draw(53, monsters)
    expect(view.diagnostics()).toMatchObject([{ id: 18, frame: 5 }])
    view.draw(56.99, monsters)
    expect(view.diagnostics()).toMatchObject([{ id: 18, frame: 5 }])
    view.draw(57, monsters)
    expect(view.diagnostics()).toEqual([])

    // A callback gap can cover the entire final frame. Expiry still happens on time.
    view.spawnHit({ id: 19, targetId: 'b', generation: 1, x: 140, y: 120 }, 60)
    view.draw(70, monsters)
    expect(view.diagnostics()).toMatchObject([{ id: 19, frame: 4 }])
    view.draw(75, monsters)
    expect(view.diagnostics()).toEqual([])
  } finally {
    view.destroy()
    assets.destroy()
    expect(damageLayer.children).toHaveLength(0)
    pool.destroy()
    damageLayer.destroy()
  }
  expect(destroySource).toHaveBeenCalledOnce()
})
