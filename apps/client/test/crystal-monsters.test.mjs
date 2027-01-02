import { RigMonsterActor, RigResourceBank } from '@crystal-cavern/monster-runtime'
import { Container, Texture } from 'pixi.js'
import { expect, test, vi } from 'vitest'
import { createCrystalViews, crystalPacks } from '../src/rendering/crystal-monsters.ts'
import { loadProjectAssets } from '../tools/asset-project.ts'

const { catalog } = loadProjectAssets()

test.each([...crystalPacks])('%s plays the authored rig across the server lifecycle', async (archetypeId, { def, atlas }) => {
  const layer = new Container()
  const bank = {
    atlas,
    textures: new Map(Object.keys(atlas.frames).map((id) => [id, Texture.WHITE])),
    acquire: vi.fn(),
    release: vi.fn(),
    destroy: vi.fn(),
  }
  const load = vi.spyOn(RigResourceBank, 'createFromImageURL').mockResolvedValue(bank)
  const dispatch = vi.spyOn(RigMonsterActor.prototype, 'dispatch')
  const views = createCrystalViews(layer, catalog)
  const m = { archetypeId, generation: 1, state: 'patrol', position: { x: 100, y: 200 }, visualTick: 1, facing: 'left' }
  const monsters = new Map([['m', m]])
  const damage = []
  function draw(dt = 0) {
    views.update(monsters, dt)
    return views.draw('m', m, { damage })
  }
  try {
    draw()
    await Promise.resolve()
    expect(draw()).toBe(true)
    const actor = dispatch.mock.contexts[0]
    const clip = () => actor.snapshot().clipId
    expect(clip()).toBe(def.states.spawn)
    const scale = (archetypeId === 'crystal-scorpion' ? 192.4 : 288) / def.bounds.height
    expect(actor.gameplayRoot.scale.x).toBeCloseTo(-scale)
    expect(actor.gameplayRoot.scale.y).toBeCloseTo(scale)
    draw(1)
    expect(clip()).toBe(def.states.alert)
    draw(1)
    draw(0.2)
    expect(clip()).toBe(def.states.idle)
    m.position.x++
    m.visualTick++
    m.facing = 'right'
    draw()
    expect(clip()).toBe(def.states.move)
    expect(actor.gameplayRoot.scale.x).toBeCloseTo(scale)
    for (const attack of def.states.attacks) {
      m.state = 'attack'
      draw()
      expect(clip()).toBe(attack)
      m.state = 'patrol'
      draw(1)
      draw(1)
    }
    expect(def.clips.some((c) => c.id === 'hit')).toBe(true)
    const pose = () => actor.visualRoot.children.map((s) => [s.x, s.y, s.rotation, s.scale.x, s.scale.y, s.alpha, s.visible])
    for (const id of [1, 2]) {
      damage.push({ id, kind: 'monster', generation: 1, targetId: 'm' })
      draw()
      expect(actor.snapshot()).toMatchObject({ clipId: 'hit-shock', duration: 0.3, time: 0 })
      const first = pose()
      draw(0.299)
      expect(pose()).toEqual(first)
      expect(clip()).toBe('hit-shock')
      expect(actor.gameplayRoot.position).toMatchObject(m.position)
    }
    draw(0.001)
    expect(clip()).toBe(def.states.move)
    m.state = 'dead'
    damage.push({ id: 3, kind: 'monster', generation: 1, targetId: 'm' })
    draw()
    expect(clip()).toBe(def.states.death)
    m.state = 'respawnWait'
    expect(draw(1)).toBe(true)
    expect(draw(1)).toBe(false)
    expect(bank.release).toHaveBeenCalledTimes(1)
    m.generation++
    m.state = 'spawning'
    draw()
    expect(dispatch.mock.contexts.at(-1).snapshot().state).toBe('spawn')
    expect(load).toHaveBeenCalledTimes(1)
    views.update(undefined, 0)
    expect(layer.children).toHaveLength(0)
  } finally {
    views.clear()
    vi.restoreAllMocks()
  }
  expect(bank.destroy).toHaveBeenCalledOnce()
})
