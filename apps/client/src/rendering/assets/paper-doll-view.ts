import { Bounds, Container, Rectangle, Sprite, type Texture } from 'pixi.js'
import type { AtlasScope } from './atlas-scope'
import {
  modularGroupSlots,
  poseClothingSlots,
  type AppearanceCalibration,
  type AtlasFrame,
  type BeginnerIdlePose,
  type ClothingFitting,
  type idleAttachmentIds,
  type ModularBodyFrame,
  type ModularDrawSlot,
  type PixelPoint,
  type PoseClothing,
  type PoseSpriteLayer,
  type StaffWeaponAnchors,
} from './catalog'

export type PaperDollLayer =
  | {
      readonly kind: 'attached'
      readonly spriteId: string
      readonly attachment: (typeof idleAttachmentIds)[number]
      readonly originPx: PixelPoint
      readonly calibration?: AppearanceCalibration
      readonly weapon?:
        | { readonly bladeTipPx: PixelPoint; readonly rotationAdjustmentDeg: number; readonly staff?: never }
        | {
            readonly rotationAdjustmentDeg: number
            readonly staff: StaffWeaponAnchors & {
              readonly lengthWorldUnits: number
              readonly nativeLengthPx: number
              readonly visible: boolean
            }
          }
    }
  | PoseSpriteLayer

export type PaperDollLayers = Readonly<Partial<Record<Exclude<ModularDrawSlot, 'baseBody'>, PaperDollLayer | null>>>
type IdlePoseFrame = BeginnerIdlePose['frames'][number]
export type PaperDollPoseFrame = Omit<IdlePoseFrame, 'attachments'> & { readonly attachments: Partial<IdlePoseFrame['attachments']> }

interface StaffTransform {
  readonly grip: PixelPoint
  readonly castOrigin: PixelPoint
  readonly bottom: PixelPoint
  readonly axisEnd: PixelPoint
  readonly lowest: PixelPoint
  readonly lengthWorldUnits: number
  readonly textureUid: number
}

const splitParts = [
  ['upperClothing', 'upperClothingFront'],
  ['accessoryBack', 'accessoryFront'],
  ['weaponBack', 'weaponFront'],
] as const

export function createPaperDollView(assets: AtlasScope, defaultPivotPx: PixelPoint, modularBounds?: AtlasFrame) {
  const root = new Container({ visible: false })
  const layersRoot = new Container()
  root.addChild(layersRoot)
  const sprites = new Map<ModularDrawSlot, Sprite>()
  let bodyGroup: Container | undefined
  let lastFrame: PaperDollPoseFrame | undefined
  let lastAnimationId: string | undefined
  let lastBaseTexture: Texture | undefined
  let lastLayers: PaperDollLayers | undefined
  let lastOrder: readonly ModularDrawSlot[] | undefined
  let lastModular: ModularBodyFrame | undefined
  let lastPivotPx: PixelPoint | undefined
  let lastClothing: PoseClothing['frames'][number] | undefined
  let lastFitting: ClothingFitting | undefined
  let lastCalibration: AppearanceCalibration | undefined
  let lastFrameIndex = -1
  let lastRevision = -1
  let visibleOrder = ''
  let garmentWasReady = false
  let lastBodyWeapon: PaperDollLayer | undefined
  let armWasOutsideBody = false
  let weapon: { readonly grip: PixelPoint; readonly tip: PixelPoint } | undefined
  let staff: StaffTransform | undefined

  return {
    root,
    get order() {
      return visibleOrder
    },
    get attachments() {
      return lastFrame?.attachments
    },
    get weapon() {
      return weapon
    },
    get staff() {
      return staff
    },
    toWorld(point: PixelPoint) {
      return { x: root.x + point.x * layersRoot.scale.x, y: root.y + point.y * layersRoot.scale.y }
    },
    draw(
      frame: PaperDollPoseFrame,
      animationId: string,
      frameIndex: number,
      baseTexture: Texture | undefined,
      order: readonly ModularDrawSlot[],
      layers: PaperDollLayers | undefined,
      x: number,
      y: number,
      scale: number,
      mirror: number,
      modular?: ModularBodyFrame,
      clothing?: PoseClothing['frames'][number],
      fitting?: ClothingFitting,
      clothingCalibration?: AppearanceCalibration,
      pivotPx = defaultPivotPx
    ) {
      root.visible = true
      root.position.set(x, y)
      layersRoot.scale.set(scale * mirror, scale)
      if (
        lastFrame !== frame ||
        lastFrameIndex !== frameIndex ||
        lastAnimationId !== animationId ||
        lastBaseTexture !== baseTexture ||
        lastLayers !== layers ||
        lastOrder !== order ||
        lastModular !== modular ||
        lastPivotPx !== pivotPx ||
        lastClothing !== clothing ||
        lastFitting !== fitting ||
        lastCalibration !== clothingCalibration ||
        lastRevision !== assets.revision
      ) {
        const bodyChanged =
          lastModular !== modular ||
          lastPivotPx !== pivotPx ||
          lastFrameIndex !== frameIndex ||
          lastOrder !== order ||
          lastClothing !== clothing ||
          lastFitting !== fitting ||
          lastCalibration !== clothingCalibration
        lastFrame = frame
        lastFrameIndex = frameIndex
        lastAnimationId = animationId
        lastBaseTexture = baseTexture
        lastLayers = layers
        lastOrder = order
        lastModular = modular
        lastPivotPx = pivotPx
        lastClothing = clothing
        lastFitting = fitting
        lastCalibration = clothingCalibration
        lastRevision = assets.revision
        const body: PaperDollLayers | undefined = modular?.layers
        const garment: PaperDollLayers | undefined = clothing
        function layerFor(slot: Exclude<ModularDrawSlot, 'baseBody'>) {
          if (garment && Object.hasOwn(garment, slot)) return garment[slot]
          return body?.[slot] ?? layers?.[slot]
        }
        const textures = new Map<ModularDrawSlot, Texture | null>()
        if (!modular && baseTexture) textures.set('baseBody', baseTexture)
        for (const slot of order) {
          if (slot === 'baseBody') continue
          const layer = layerFor(slot)
          if (layer === null) textures.set(slot, null)
          else if (layer && (layer.kind !== 'attached' || frame.attachments[layer.attachment])) {
            const texture =
              layer.kind === 'attached'
                ? assets.textureAt(layer.spriteId, 'idle', 0)
                : assets.textureAt(layer.spriteId, modular ? 'idle' : animationId, frameIndex)
            if (texture) textures.set(slot, texture)
          }
        }
        const garmentReady = Boolean(clothing && poseClothingSlots.every((slot) => clothing[slot] === null || textures.has(slot)))
        if (clothing && !garmentReady) {
          for (const slot of poseClothingSlots) textures.delete(slot)
        }
        const garmentFit = garmentReady ? fitting : undefined
        const garmentCalibration = garmentFit && (clothingCalibration ?? garmentFit.defaultCalibration)
        const garmentScale = garmentCalibration?.scale ?? 1
        const garmentX = garmentFit && garmentCalibration ? garmentFit.originPx.x * (1 - garmentScale) + garmentCalibration.xPx : 0
        const garmentY = garmentFit && garmentCalibration ? garmentFit.originPx.y * (1 - garmentScale) + garmentCalibration.yPx : 0
        // 成組選用的兩片共用載入結果，單片髮型及診斷隱藏仍可獨立呈現。
        if (layers?.backHair && layers.frontHair && (!textures.has('backHair') || !textures.has('frontHair'))) {
          if (order.includes('backHair') && order.includes('frontHair')) {
            textures.delete('backHair')
            textures.delete('frontHair')
          }
        }
        for (const [first, second] of splitParts) {
          if (modular && first === 'upperClothing') continue
          if (order.includes(first) && order.includes(second) && (!textures.has(first) || !textures.has(second))) {
            textures.delete(first)
            textures.delete(second)
          }
        }
        if (!textures.get('weaponBack') && !textures.get('weaponFront')) textures.delete('bodyForeground')

        const back = layers?.weaponBack
        const staffLayer = back?.kind === 'attached' && back.weapon?.staff
        // 長杖和近手臂各自繪製，所有衣物和髮片都留在長杖後方。
        if (staffLayer && !textures.get('nearArm')) textures.delete('weaponBack')
        const armOutsideBody = Boolean(staffLayer && textures.get('weaponBack'))
        const bodyWeapon =
          modular && !staffLayer && back?.kind === 'attached' && back.weapon && textures.get('weaponBack') ? back : undefined
        const visibleSlots = order.filter(
          (slot) =>
            textures.get(slot) && (!(bodyWeapon || armOutsideBody) || slot !== 'weaponBack') && (!armOutsideBody || slot !== 'nearArm')
        )
        if (bodyWeapon) visibleSlots.splice(visibleSlots.indexOf('nearArm'), 0, 'weaponBack')
        if (armOutsideBody) visibleSlots.push('weaponBack', 'nearArm')
        if (modular && !bodyGroup) {
          bodyGroup = new Container()
          layersRoot.addChild(bodyGroup)
        }
        if (bodyGroup) {
          bodyGroup.visible = Boolean(modular)
          if (modular && !bodyGroup.isCachedAsTexture) {
            // 先以邏輯畫布整像素合成，再整組線性取樣，避免相鄰半透明邊緣分開過濾。
            bodyGroup.cacheAsTexture({ resolution: 1, antialias: false, scaleMode: 'linear' })
          } else if (!modular && bodyGroup.isCachedAsTexture) {
            bodyGroup.cacheAsTexture(false)
          }
        }
        weapon = undefined
        staff = undefined
        for (const [slot, sprite] of sprites) sprite.visible = Boolean(textures.get(slot))
        let groupIndex = 0
        let directIndex = 0
        for (const slot of visibleSlots) {
          const texture = textures.get(slot)
          if (!texture) continue
          const inBodyGroup =
            (modularGroupSlots.has(slot) && !(armOutsideBody && slot === 'nearArm')) || (slot === 'weaponBack' && bodyWeapon)
          const group = modular && inBodyGroup ? bodyGroup : undefined
          if (group && groupIndex === 0) layersRoot.setChildIndex(group, directIndex++)
          const parent = group ?? layersRoot
          const index = group ? groupIndex++ : directIndex++
          let sprite = sprites.get(slot)
          if (!sprite) {
            sprite = new Sprite()
            sprites.set(slot, sprite)
          }
          if (sprite.parent !== parent) parent.addChild(sprite)
          if (parent.getChildIndex(sprite) !== index) parent.setChildIndex(sprite, index)
          if (sprite.texture !== texture) sprite.texture = texture
          const layer = slot === 'baseBody' ? undefined : layerFor(slot)
          const calibration = layer?.kind === 'attached' ? layer.calibration : undefined
          const isGarment = garmentFit && clothing && Object.hasOwn(clothing, slot)
          sprite.scale.set(isGarment ? garmentScale : (calibration?.scale ?? 1))
          if (layer?.kind === 'attached') {
            const anchor = frame.attachments[layer.attachment]
            if (!anchor) continue
            const { x, y, rotationDeg } = anchor
            sprite.pivot.set(layer.originPx.x, layer.originPx.y)
            sprite.position.set(x - pivotPx.x + (calibration?.xPx ?? 0), y - pivotPx.y + (calibration?.yPx ?? 0))
            sprite.angle = rotationDeg + (layer.weapon?.rotationAdjustmentDeg ?? 0)
            if (layer.weapon) {
              sprite.updateLocalTransform()
              const transform = sprite.localTransform
              const grip = transform.apply(layer.originPx)
              const staffLayer = layer.weapon.staff
              if (staffLayer) {
                sprite.visible = staffLayer.visible
                const { bottomPx, castOriginPx, lengthWorldUnits, nativeLengthPx, silhouettePx } = staffLayer
                const bottom = transform.apply(bottomPx)
                const axisEnd = transform.apply({ x: bottomPx.x + nativeLengthPx, y: bottomPx.y })
                const lowest = silhouettePx.reduce((lowest, point) => {
                  const placed = transform.apply(point)
                  return placed.y > lowest.y ? placed : lowest
                }, bottom)
                staff = {
                  grip,
                  castOrigin: transform.apply(castOriginPx),
                  bottom,
                  axisEnd,
                  lowest,
                  lengthWorldUnits,
                  textureUid: texture.uid,
                }
              } else {
                weapon = { grip, tip: transform.apply(layer.weapon.bladeTipPx) }
              }
            }
          } else {
            const offset = layer?.offsetPx ?? frame.offsetPx
            sprite.pivot.set(0, 0)
            sprite.position.set(
              (isGarment ? offset.x * garmentScale + garmentX : offset.x) - pivotPx.x,
              (isGarment ? offset.y * garmentScale + garmentY : offset.y) - pivotPx.y
            )
            sprite.angle = 0
          }
        }
        visibleOrder = visibleSlots.filter((slot) => sprites.get(slot)?.visible).join(' → ')
        if (
          modular &&
          bodyGroup &&
          (bodyChanged || garmentReady !== garmentWasReady || bodyWeapon !== lastBodyWeapon || armOutsideBody !== armWasOutsideBody)
        ) {
          const { x, y, width, height } = modular.boundsPx ?? modularBounds ?? { x: 0, y: 0, width: 384, height: 384 }
          const bounds = new Bounds(x - pivotPx.x, y - pivotPx.y, x + width - pivotPx.x, y + height - pivotPx.y)
          const garmentBox = garmentFit?.boundsPx
          if (garmentBox) {
            bounds.addFrame(
              garmentBox.x * garmentScale + garmentX - pivotPx.x - 2,
              garmentBox.y * garmentScale + garmentY - pivotPx.y - 2,
              (garmentBox.x + garmentBox.width) * garmentScale + garmentX - pivotPx.x + 2,
              (garmentBox.y + garmentBox.height) * garmentScale + garmentY - pivotPx.y + 2
            )
          }
          const sword = bodyWeapon && sprites.get('weaponBack')
          if (sword) {
            // 把旋轉後的整張劍片納入離屏範圍，保留伸出素體的劍尖和護手。
            sword.updateLocalTransform()
            bounds.addFrame(0, 0, sword.texture.width, sword.texture.height, sword.localTransform)
          }
          bounds.ceil()
          bodyGroup.boundsArea = new Rectangle(bounds.x, bounds.y, bounds.width, bounds.height)
          bodyGroup.updateCacheTexture()
        }
        lastBodyWeapon = bodyWeapon
        armWasOutsideBody = armOutsideBody
        garmentWasReady = garmentReady
      }
    },
  }
}
