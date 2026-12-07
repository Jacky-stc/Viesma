import type { WorldPoint } from '@viesma/domain'
import { initialPlayerAttackBalance, type NormalizedMap } from '@viesma/game-data'
import { createSolidObstructionTest, ticksPerSecond } from '@viesma/simulation'
import { Container, Sprite, type Text } from 'pixi.js'
import { damageDisplayMilliseconds } from '../multiplayer/combat-presentation'
import type { AtlasScope } from './assets/atlas-scope'
import type { SpriteAsset } from './assets/catalog'
import type { MonsterVisualFrame } from './assets/sprite-views'
import { createDamageNumber, drawDamageNumber } from './damage-number-view'
import { facingScale, type PlayerVisualFrame } from './player-view'

export const staffFireImpactPreview = {
  spriteId: 'fire-impact-01',
  reach: 240,
  height: 80,
  maxTargets: 3,
  amount: 100,
  frameDurationsTicks: [1, 1, 3, 3, 3, 4],
} as const

const impactClip = 'impact'
type PreviewMonsters = ReadonlyMap<string, Pick<MonsterVisualFrame, 'position' | 'state' | 'generation'>>

function impactCenter({ x, y }: WorldPoint): WorldPoint {
  return { x, y: y - initialPlayerAttackBalance.monsterCenterAboveAnchorWorldUnits }
}

export function selectStaffImpactTargets(
  center: WorldPoint,
  facing: PlayerVisualFrame['facing'],
  monsters: PreviewMonsters | undefined,
  colliders: NormalizedMap['colliders']
) {
  if (!monsters?.size) return []
  const { reach, height, maxTargets } = staffFireImpactPreview
  const isObstructed = createSolidObstructionTest(colliders)
  const eligible: { targetId: string; generation: number | undefined; x: number; y: number; distanceSquared: number }[] = []
  for (const [targetId, { position, state, generation }] of monsters) {
    if (state === 'rewardPending' || state === 'dead' || state === 'respawnWait') continue
    const { x, y } = impactCenter(position)
    const forward = (x - center.x) * facingScale[facing]
    const vertical = y - center.y
    if (forward < 0 || forward > reach || Math.abs(vertical) > height / 2 || isObstructed(center, { x, y })) continue
    eligible.push({ targetId, generation, x, y, distanceSquared: forward ** 2 + vertical ** 2 })
  }
  return eligible
    .sort((a, b) => a.distanceSquared - b.distanceSquared || (a.targetId < b.targetId ? -1 : Number(a.targetId > b.targetId)))
    .slice(0, maxTargets)
}

export function staffImpactFrameAt(elapsedTicks: number) {
  let end = 0
  return staffFireImpactPreview.frameDurationsTicks.findIndex((duration) => {
    end += duration
    return elapsedTicks + 1e-9 < end
  })
}

export function createStaffFireImpactView(assets: AtlasScope, asset: SpriteAsset, damageLayer: Container) {
  const root = new Container()
  const active: {
    readonly target: ReturnType<typeof selectStaffImpactTargets>[number]
    readonly startedTick: number
    sprite: Sprite | undefined
    readonly number: Text
    frame: number | null
    attached: boolean
  }[] = []

  function clear() {
    for (const { sprite, number } of active) {
      sprite?.destroy()
      number.destroy()
    }
    active.length = 0
  }

  return {
    root,
    prepare() {
      assets.prepare(asset.id, true)
    },
    spawn(targets: ReturnType<typeof selectStaffImpactTargets>, tick: number) {
      for (const target of targets) {
        const sprite = new Sprite({ anchor: 0.5, visible: false })
        sprite.position.set(target.x, target.y)
        root.addChild(sprite)
        const number = createDamageNumber(staffFireImpactPreview.amount, false, true)
        damageLayer.addChild(number)
        active.push({ target, startedTick: tick, sprite, number, frame: null, attached: true })
      }
    },
    draw(tick: number, monsters: PreviewMonsters | undefined) {
      for (let i = active.length - 1; i >= 0; i--) {
        const impact = active[i]
        if (!impact) continue
        const elapsed = Math.max(0, tick - impact.startedTick)
        const progress = (elapsed * 1000) / (ticksPerSecond * damageDisplayMilliseconds)
        if (progress + 1e-9 >= 1) {
          impact.sprite?.destroy()
          impact.number.destroy()
          active.splice(i, 1)
          continue
        }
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
                const { x, y } = impactCenter(monster.position)
                sprite.position.set(x, y)
              } else {
                impact.attached = false
              }
            }
            const texture = assets.textureAt(asset.id, impactClip, nextFrame)
            impact.frame = texture ? nextFrame : null
            sprite.visible = texture !== undefined
            if (texture && sprite.texture !== texture) {
              sprite.texture = texture
              sprite.width = asset.renderWidth
              sprite.height = asset.renderHeight
            }
          }
        }
        drawDamageNumber(impact.number, impact.target.x, impact.target.y, progress)
      }
    },
    diagnostics: () =>
      active.map(({ target, sprite, frame, number }) => ({
        targetId: target.targetId,
        x: sprite?.x ?? target.x,
        y: sprite?.y ?? target.y,
        frame,
        damage: number.text,
      })),
    clear,
    destroy() {
      clear()
      root.destroy()
    },
  }
}
