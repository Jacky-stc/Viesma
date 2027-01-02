import {
  atlasSchema,
  parseMonsterDefinition,
  RigMonsterActor,
  RigResourceBank,
  validateAtlasBindings,
} from '@crystal-cavern/monster-runtime'
import type { Container } from 'pixi.js'
import type { AssetCatalog } from './assets/catalog'
import golemAtlas from './assets/crystal-golem/atlas.json?raw'
import golem from './assets/crystal-golem/definition.json?raw'
import scorpionAtlas from './assets/crystal-scorpion/atlas.json?raw'
import scorpion from './assets/crystal-scorpion/definition.json?raw'
import type { MonsterVisualFrame } from './assets/sprite-views'
import type { WorldRenderer } from './world-renderer'

function pack(raw: string, metadata: string, height: number) {
  const def = parseMonsterDefinition(JSON.parse(raw))
  const atlas = atlasSchema.parse(JSON.parse(metadata))
  const errors = validateAtlasBindings(def, atlas)
  if (errors.length) throw new Error(errors.join(', '))
  return { def, atlas, height }
}

export const crystalPacks = new Map<string, ReturnType<typeof pack>>([
  ['crystal-scorpion', pack(scorpion, scorpionAtlas, 192.4)],
  ['crystal-golem', pack(golem, golemAtlas, 288)],
])

type Frame = Parameters<WorldRenderer['render']>[0]

export function createCrystalViews(layer: Container, catalog: AssetCatalog) {
  const banks = new Map<string, { bank?: RigResourceBank }>()
  const views = new Map<string, ReturnType<typeof spawn>>()

  function spawn(bank: RigResourceBank, monster: MonsterVisualFrame, asset: ReturnType<typeof pack>) {
    const actor = new RigMonsterActor(asset.def, bank)
    layer.addChild(actor.gameplayRoot)
    actor.dispatch({ type: 'spawn' })
    return {
      actor,
      generation: monster.generation,
      x: monster.position.x,
      tick: monster.visualTick,
      moving: false,
      attacking: false,
      attacks: 0,
      lastHit: 0,
      alert: true,
    }
  }

  function draw(id: string, monster: MonsterVisualFrame, frame: Frame) {
    const { archetypeId, position, state, facing, visualTick } = monster
    const asset = crystalPacks.get(archetypeId)
    if (!asset) return false
    let view = views.get(id)
    if (state === 'respawnWait') return !!view
    if (!view) {
      const entry = banks.get(archetypeId)
      if (!entry) {
        const pending: { bank?: RigResourceBank } = {}
        banks.set(archetypeId, pending)
        const image = catalog.effectImages?.[archetypeId]
        if (!image) throw new Error('Missing crystal atlas: ' + archetypeId)
        void RigResourceBank.createFromImageURL(import.meta.env.BASE_URL + image.output, asset.atlas).then(
          (bank) => {
            if (banks.get(archetypeId) === pending) pending.bank = bank
            else bank.destroy()
          },
          (error: unknown) => console.error('Crystal atlas failed to load', archetypeId, error)
        )
      }
      if (!entry?.bank) return false
      view = spawn(entry.bank, monster, asset)
      views.set(id, view)
    }
    const { actor } = view
    const scale = asset.height / asset.def.bounds.height
    actor.gameplayRoot.position.set(position.x, position.y)
    actor.gameplayRoot.scale.set(facing === 'left' ? -scale : scale, scale)
    if (state === 'dead' || state === 'rewardPending') {
      actor.dispatch({ type: 'death' })
      return true
    }
    if (visualTick !== view.tick) {
      view.moving = position.x !== view.x
      view.tick = visualTick
      view.x = position.x
    }
    for (const hit of frame.damage ?? []) {
      if (hit.kind !== 'monster' || hit.targetId !== id || hit.generation !== view.generation || hit.id <= view.lastHit) continue
      view.lastHit = hit.id
      // Restart at zero even on a repeated hit. The overlay API retains part of the previous hit.
      actor.playClip(asset.def.states.hit, false)
      view.alert = false
    }
    const { state: action, time, duration } = actor.snapshot()
    if (action === 'hit') {
      if (state !== 'attack') view.attacking = false
      return true
    }
    if (state === 'attack' && !view.attacking) {
      const clips = asset.def.states.attacks
      actor.dispatch({ type: 'attack', clip: clips[view.attacks++ % clips.length] ?? asset.def.states.attack })
      view.alert = false
    } else if (action !== 'attack' && action !== 'spawn' && (action !== 'alert' || time >= duration || view.moving)) {
      if (view.alert && !view.moving) {
        actor.playClip(asset.def.states.alert, false)
        view.alert = false
      } else {
        view.alert = false
        const desired = state === 'patrol' && view.moving ? 'move' : 'idle'
        if (action !== desired) actor.dispatch({ type: desired })
      }
    }
    view.attacking = state === 'attack'
    return true
  }

  return {
    draw,
    update(monsters: ReadonlyMap<string, MonsterVisualFrame> | undefined, seconds: number) {
      for (const [id, { actor, generation }] of views) {
        const monster = monsters?.get(id)
        actor.update(seconds)
        const pose = actor.snapshot()
        if (
          !monster ||
          monster.archetypeId !== actor.def.id ||
          monster.generation !== generation ||
          (monster.state === 'respawnWait' && (!pose.dead || pose.time >= pose.duration))
        ) {
          actor.destroy()
          views.delete(id)
        }
      }
    },
    clear() {
      for (const { actor } of views.values()) actor.destroy()
      views.clear()
      for (const { bank } of banks.values()) bank?.destroy()
      banks.clear()
    },
  }
}
