import { SlimeActor, SlimeCrowd, SlimeResources, parseEditorPreset, type Viewport } from '@monster-studio/slime-runtime'
import { slimeBody } from '@viesma/game-data'
import type { Container } from 'pixi.js'
import rawPreset from './assets/slime-preset-v011.json?raw'
import type { MonsterVisualFrame } from './assets/sprite-views'
import type { WorldRenderer } from './world-renderer'

const preset = parseEditorPreset(JSON.parse(rawPreset))
type Frame = Parameters<WorldRenderer['render']>[0]

export function createSlimes(layer: Container) {
  const crowd = new SlimeCrowd({ lod: 'high', physics: '120', adaptiveRate: false, culling: false })
  const actors = new Map<string, ReturnType<typeof spawn>>()
  let bank: SlimeResources | undefined
  let loading: Promise<SlimeResources> | undefined
  const scale = slimeBody.renderWidth / preset.parameters.size

  function spawn(resources: SlimeResources, monster: MonsterVisualFrame) {
    const actor = new SlimeActor(resources, preset.parameters, undefined, preset.visual)
    layer.addChild(actor.gameplayRoot)
    crowd.add(actor, preset.parameters.size)
    return {
      actor,
      nextHop: (Math.random() * 5) as number | null,
      generation: monster.generation,
      x: monster.position.x,
      tick: monster.visualTick,
      attacking: false,
      lastHit: 0,
    }
  }

  function remove(id: string, actor: SlimeActor) {
    crowd.remove(actor)
    actor.destroy()
    actors.delete(id)
  }

  function draw(id: string, monster: MonsterVisualFrame, frame: Frame) {
    if (monster.state === 'respawnWait') {
      const actor = actors.get(id)?.actor
      // Keep only the cosmetic fade after the server's one-second corpse phase.
      return actor?.model.state === 'death' && actor.model.alpha > 0
    }
    if (!bank) {
      if (!loading) {
        const request = SlimeResources.create(undefined, undefined, preset.assets)
        loading = request
        void request.then(
          (resources) => {
            if (loading === request) bank = resources
            else resources.destroy()
          },
          (error: unknown) => {
            if (loading === request) console.error('Slime resources failed to load', error)
          }
        )
      }
      return false
    }
    let view = actors.get(id)
    if (view && view.generation !== monster.generation) {
      remove(id, view.actor)
      view = undefined
    }
    if (!view) {
      view = spawn(bank, monster)
      actors.set(id, view)
    }
    const { actor } = view
    const { position, facing, state } = monster
    const sign = facing === 'left' ? -1 : 1
    actor.gameplayRoot.position.set(position.x, position.y)
    actor.gameplayRoot.scale.set(sign * scale, scale)
    if (actor.model.state === 'death') return actor.model.alpha > 0

    if (state === 'dead' || state === 'rewardPending') {
      actor.dispatch({ type: 'death' })
      return true
    }
    for (const hit of frame.damage ?? []) {
      if (hit.kind !== 'monster' || hit.targetId !== id || hit.generation !== view.generation || hit.id <= view.lastHit) continue
      view.lastHit = hit.id
      // Fixed mesh reaction only. Horizontal motion comes from the server.
      if (actor.model.state === 'move' || actor.model.state === 'attack') actor.dispatch({ type: 'idle' })
      actor.dispatch({ type: 'hit', strength: 1.6, from: 'top' })
    }
    const action = actor.model.state
    // Use the actor clock so pauses and room changes cannot queue up hops.
    if (view.nextHop === null && action !== 'move') view.nextHop = actor.model.time + Math.random() * 5
    // Keep advancing world coordinates while the preset's shock reaction plays.
    const reacting = action === 'hit' && actor.presentation.expression === 'shock'
    if (!reacting && state === 'attack') {
      if (!view.attacking) actor.dispatch({ type: 'attack', direction: 1 })
    } else if (!reacting && action !== 'attack' && monster.visualTick !== view.tick) {
      const moving = state === 'patrol' && position.x !== view.x
      if (moving && view.nextHop !== null && actor.model.time >= view.nextHop) {
        actor.dispatch({ type: 'move', direction: 1 })
        view.nextHop = null
      }
      if (!moving && action === 'move') actor.dispatch({ type: 'idle' })
    }
    view.attacking = !reacting && state === 'attack'
    view.tick = monster.visualTick
    view.x = position.x
    return true
  }

  return {
    draw,
    update(monsters: ReadonlyMap<string, MonsterVisualFrame> | undefined, seconds: number, viewport: Viewport) {
      for (const [id, view] of actors) {
        const monster = monsters?.get(id)
        if (
          monster?.archetypeId !== 'slime' ||
          monster.generation !== view.generation ||
          (monster.state === 'respawnWait' && (view.actor.model.state !== 'death' || view.actor.model.alpha <= 0))
        )
          remove(id, view.actor)
      }
      crowd.update(seconds, viewport)
    },
    clear() {
      for (const [id, view] of actors) remove(id, view.actor)
      loading = undefined
      bank?.destroy()
      bank = undefined
    },
  }
}
