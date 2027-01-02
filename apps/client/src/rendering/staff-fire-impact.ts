import type { WorldPoint } from '@viesma/domain'
import { initialPlayerAttackBalance, type NormalizedMap } from '@viesma/game-data'
import type { CombatDamage } from '@viesma/protocol'
import { createSolidObstructionTest, monsterHitbox, ticksPerSecond } from '@viesma/simulation'
import { Container, Sprite } from 'pixi.js'
import { damageDisplayMilliseconds } from '../multiplayer/combat-presentation'
import type { AtlasScope } from './assets/atlas-scope'
import type { SpriteAsset } from './assets/catalog'
import type { MonsterVisualFrame } from './assets/sprite-views'
import { type DamagePool, type DamageView, drawDamageNumber } from './damage-number-view'
import { facingScale, type PlayerVisualFrame } from './player-view'

const staffFireImpactPreview = {
  reach: 240,
  height: 80,
  maxTargets: 3,
  amount: 100,
} as const

export const staffFireImpactSpriteId = 'fire-impact-01'
const impactFrameDurations = [1, 1, 3, 3, 3, 4] as const
const impactClip = 'impact'
type ImpactMonsters = ReadonlyMap<string, Pick<MonsterVisualFrame, 'position' | 'state' | 'generation' | 'archetypeId'>>
type ImpactTarget = WorldPoint & { readonly targetId: string; readonly generation: number | undefined; readonly id?: number }

function impactCenter({ x, y }: WorldPoint): WorldPoint {
  return { x, y: y - initialPlayerAttackBalance.monsterCenterAboveAnchorWorldUnits }
}

export function selectStaffImpactTargets(
  center: WorldPoint,
  facing: PlayerVisualFrame['facing'],
  monsters: ImpactMonsters | undefined,
  colliders: NormalizedMap['colliders']
) {
  if (!monsters?.size) return []
  const { reach, height, maxTargets } = staffFireImpactPreview
  const isObstructed = createSolidObstructionTest(colliders)
  const eligible: { targetId: string; generation: number | undefined; x: number; y: number; distanceSquared: number }[] = []
  for (const [targetId, { position, state, generation, archetypeId }] of monsters) {
    if (state === 'rewardPending' || state === 'dead' || state === 'respawnWait') continue
    const { x, y, halfWidth, halfHeight } = monsterHitbox(position, archetypeId)
    const forward = (x - center.x) * facingScale[facing]
    const vertical = y - center.y
    if (
      forward < -halfWidth ||
      forward > reach + halfWidth ||
      Math.abs(vertical) > height / 2 + halfHeight ||
      isObstructed(center, { x, y })
    )
      continue
    eligible.push({ targetId, generation, x, y, distanceSquared: forward ** 2 + vertical ** 2 })
  }
  return eligible
    .sort((a, b) => a.distanceSquared - b.distanceSquared || (a.targetId < b.targetId ? -1 : Number(a.targetId > b.targetId)))
    .slice(0, maxTargets)
}

export function staffImpactFrameAt(elapsedTicks: number) {
  let end = 0
  let frame = 0
  for (const duration of impactFrameDurations) {
    end += duration
    if (elapsedTicks + 1e-9 < end) return frame
    frame++
  }
  return -1
}

export function createStaffFireImpactView(assets: AtlasScope, asset: SpriteAsset, previewDamageLayer?: Container, pool?: DamagePool) {
  const root = new Container()
  const active: {
    readonly target: ImpactTarget
    readonly startedTick: number
    sprite: Sprite | undefined
    readonly number: DamageView | undefined
    frame: number | null
    attached: boolean
  }[] = []

  function clear() {
    for (const { sprite, number } of active) {
      sprite?.destroy()
      if (number) pool?.release(number)
    }
    active.length = 0
  }

  function spawn(target: ImpactTarget, tick: number, number?: DamageView) {
    const sprite = new Sprite({ anchor: 0.5, visible: false })
    sprite.position.set(target.x, target.y)
    root.addChild(sprite)
    active.push({ target, startedTick: tick, sprite, number, frame: null, attached: true })
  }

  return {
    root,
    prepare() {
      assets.prepare(asset.id, true)
    },
    spawnHit(hit: Extract<CombatDamage, { kind: 'monster' }>, tick: number) {
      const { id, targetId, generation } = hit
      spawn({ id, targetId, generation, ...impactCenter(hit) }, tick)
    },
    spawnPreview(targets: ReturnType<typeof selectStaffImpactTargets>, tick: number) {
      if (!previewDamageLayer || !pool) return
      for (const target of targets) {
        const number = pool.take(String(staffFireImpactPreview.amount))
        number.text = '預覽 ' + number.text
        previewDamageLayer.addChild(number)
        spawn(target, tick, number)
      }
    },
    draw(tick: number, monsters: ImpactMonsters | undefined, zoom = 1) {
      for (let i = active.length - 1; i >= 0; i--) {
        const impact = active[i]
        if (!impact) continue
        const elapsed = Math.max(0, tick - impact.startedTick)
        const { sprite } = impact
        if (sprite) {
          const nextFrame = staffImpactFrameAt(elapsed)
          if (nextFrame < 0) {
            sprite.destroy()
            impact.sprite = undefined
            impact.frame = null
          } else {
            if (impact.attached) {
              const monster = monsters?.get(impact.target.targetId)
              if (monster && monster.generation === impact.target.generation && monster.state !== 'respawnWait') {
                const { x, y } = monsterHitbox(monster.position, monster.archetypeId)
                sprite.position.set(x, y)
              } else {
                impact.attached = false
              }
            }
            if (impact.frame !== nextFrame) {
              const texture = assets.textureAt(asset.id, impactClip, nextFrame)
              impact.frame = texture ? nextFrame : null
              if (texture) {
                sprite.texture = texture
                sprite.width = asset.renderWidth
                sprite.height = asset.renderHeight
                sprite.visible = true
              }
            }
          }
        }
        const progress = (elapsed * 1000) / (ticksPerSecond * damageDisplayMilliseconds)
        if (impact.number && progress + 1e-9 < 1) drawDamageNumber(impact.number, impact.target.x, impact.target.y - 16, progress, zoom)
        else if (!impact.sprite) {
          if (impact.number) pool?.release(impact.number)
          active.splice(i, 1)
        }
      }
    },
    diagnostics: () =>
      active.map(({ target, sprite, frame, number }) => ({
        targetId: target.targetId,
        x: sprite?.x ?? target.x,
        y: sprite?.y ?? target.y,
        frame,
        ...(target.id !== undefined && { id: target.id }),
        ...(number && { damage: number.text }),
      })),
    clear,
    destroy() {
      clear()
      root.destroy()
    },
  }
}
