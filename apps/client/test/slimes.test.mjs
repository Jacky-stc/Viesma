import { SlimeActor, SlimeResources } from '@monster-studio/slime-runtime'
import { Container, Texture } from 'pixi.js'
import { expect, test, vi } from 'vitest'
import { createSlimes } from '../src/rendering/slimes.ts'

test('slime interrupts a hop with shock, stacks distinct hits and finishes death before cleanup', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  const bank = {
    acquire: vi.fn(),
    release: vi.fn(),
    destroy: vi.fn(),
    getBody: () => Texture.WHITE,
    faces: { idle: Texture.WHITE, angry: Texture.WHITE, shock: Texture.WHITE },
    shadow: Texture.WHITE,
  }
  const load = vi.spyOn(SlimeResources, 'create').mockResolvedValue(bank)
  const dispatch = vi.spyOn(SlimeActor.prototype, 'dispatch')
  const layer = new Container()
  const slimes = createSlimes(layer)
  const monster = { archetypeId: 'slime', generation: 1, position: { x: 50, y: 100 }, visualTick: 1, state: 'patrol', facing: 'left' }
  const frame = { localId: 'p', position: { x: 0 }, damage: [] }
  function draw(seconds = 0.02) {
    slimes.draw('s', monster, frame)
    slimes.update(new Map([['s', monster]]), seconds, { x: 0, y: 0, width: 200, height: 200, zoom: 1 })
  }
  try {
    draw()
    await Promise.resolve()
    draw()
    monster.position.x--
    monster.visualTick++
    draw()
    draw(0.5)
    const actor = dispatch.mock.contexts[0]
    expect(actor.model.height).toBeGreaterThan(0)
    for (const id of [1, 2]) {
      monster.position.x--
      monster.visualTick++
      frame.damage.push({ kind: 'monster', generation: 1, targetId: 's', attackerId: 'p', x: 49, id })
      draw()
      expect(actor.model.state).toBe('hit')
      expect(actor.presentation.expression).toBe('shock')
    }
    monster.position.x--
    monster.visualTick++
    draw(0.3)
    expect(actor.model.height).toBeLessThan(2)
    expect(actor.model.activeHits).toBe(2)
    expect(actor.model.state).toBe('hit')
    expect(actor.model.grid).toBe(24)
    expect(actor.model.stepHz).toBe(120)
    expect(actor.gameplayRoot.y).toBe(100)
    expect(actor.gameplayRoot.scale.x).toBeCloseTo(-86.4 / 164)
    expect(actor.gameplayRoot.scale.y).toBeCloseTo(86.4 / 164)
    draw(0.3)
    monster.position.x--
    monster.visualTick++
    draw()
    expect(actor.model.state).toBe('move')
    monster.state = 'attack'
    draw()
    draw()
    frame.damage.push({ kind: 'monster', generation: 1, targetId: 's', id: 3 })
    monster.state = 'rewardPending'
    draw()
    monster.state = 'dead'
    draw()
    draw()
    expect(dispatch.mock.calls.map(([event]) => event.type)).toEqual(['move', 'idle', 'hit', 'hit', 'move', 'attack', 'death'])
    expect(dispatch.mock.calls[2][0].from).toBe('top')
    monster.state = 'respawnWait'
    draw(1)
    draw(1)
    draw()
    expect(layer.children).toHaveLength(0)
    expect(bank.release).toHaveBeenCalledTimes(1)
    slimes.clear()
    expect(bank.destroy).toHaveBeenCalledTimes(1)
    monster.state = 'spawning'
    monster.generation++
    vi.mocked(Math.random).mockReturnValue(0.8)
    draw()
    await Promise.resolve()
    draw()
    expect(layer.children).toHaveLength(1)
    expect(load).toHaveBeenCalledTimes(2)
    monster.state = 'patrol'
    dispatch.mockClear()
    for (let i = 0; i < 4; i++) {
      monster.visualTick++
      monster.position.x--
      draw(1)
    }
    expect(dispatch).not.toHaveBeenCalled()
    monster.visualTick++
    monster.position.x--
    draw()
    expect(dispatch).toHaveBeenCalledWith({ type: 'move', direction: 1 })
  } finally {
    slimes.clear()
    vi.restoreAllMocks()
  }
})
