import { Container, Rectangle, Sprite, Texture } from 'pixi.js'
import type { AssetCatalog } from './assets/catalog'
import { loadTextureImage } from './assets/texture-image'
import gold from './default-gold/manifest.json'
import { animationDefaults, minSpacing, referenceSize, type AnimationPreset } from './feedback-presets'

type Glyph = (typeof gold.glyphs)['0']
type Skin = Omit<typeof gold, 'glyphs'> & { glyphs: Record<string, Glyph> }
export function compose(value: string, skin: Skin = gold, spacing = skin.spacing, group = false) {
  if (!/^(MISS|[+-]?\d{1,16})$/.test(value)) throw Error('Invalid damage label')
  const label = group ? value.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : value
  const gap = (Math.max(minSpacing, spacing) * skin.referenceHeight) / referenceSize
  let cursor = 0,
    left = Infinity,
    right = -Infinity
  const parts = (label === 'MISS' ? [label] : [...label]).map((key) => {
    const glyph = skin.glyphs[key]
    if (!glyph) throw Error('Missing glyph ' + key)
    const x = cursor + glyph.bearingX
    left = Math.min(left, x)
    right = Math.max(right, x + glyph.frame.width)
    cursor += glyph.advance + gap
    return { key, x, y: -glyph.bearingY }
  })
  for (const part of parts) part.x -= (left + right) / 2
  return parts
}

const manifests = new Map(
  Object.values(import.meta.glob<Skin>('./*/manifest.json', { eager: true, import: 'default' })).map((skin) => [skin.id, skin])
)
export async function loadDamagePool(signal: AbortSignal, catalog: AssetCatalog) {
  const images = new Map<string, Awaited<ReturnType<typeof loadTextureImage>>>()
  const frames = new Map<string, Texture>()
  function dispose() {
    for (const texture of frames.values()) texture.destroy(false)
    for (const image of images.values()) image.destroy()
  }
  try {
    for (const id of new Set(Object.values(animationDefaults).map((p) => p.skin))) {
      const skin = manifests.get(id)
      if (!skin || skin.schemaVersion !== 1) throw Error('Unknown skin ' + id)
      const asset = catalog.hudImages?.[skin.atlas]
      if (!asset) throw Error('Missing damage atlas ' + skin.atlas)
      const image = await loadTextureImage(asset, import.meta.env.BASE_URL, signal, 'linear')
      images.set(id, image)
      for (const {
        id: key,
        frame: { x, y, width, height },
      } of Object.values(skin.glyphs)) {
        frames.set(id + key, new Texture({ source: image.source, frame: new Rectangle(x, y, width, height) }))
      }
    }
    return damagePool(frames, dispose)
  } catch (error) {
    dispose()
    throw error
  }
}

export type DamageView = Container & { text: string; preset: AnimationPreset; reference: number }
export type DamagePool = ReturnType<typeof damagePool>
export function damagePool(frames: Map<string, Texture>, dispose: () => void) {
  const groups: DamageView[] = [],
    sprites: Sprite[] = []
  const active = new Set<DamageView>()
  let glyphCount = 0
  function release(view: DamageView) {
    if (!active.delete(view)) return
    view.removeFromParent()
    for (const child of view.removeChildren()) sprites.push(child as Sprite)
    groups.push(view)
  }
  return {
    take(value: string, preset = animationDefaults.normal, spacing?: number, group = false) {
      const skin = manifests.get(preset.skin)
      if (!skin) throw Error('Unknown skin ' + preset.skin)
      const view = groups.pop() ?? (new Container() as DamageView)
      view.visible = true
      view.text = value
      view.preset = preset
      view.reference = value === 'MISS' ? (skin.glyphs.MISS?.frame.height ?? skin.referenceHeight) : skin.referenceHeight
      for (const { key, x, y } of compose(value, skin, spacing, group)) {
        const sprite = sprites.pop() ?? new Sprite()
        const texture = frames.get(skin.id + key)
        if (!texture) throw Error('Missing damage frame ' + key)
        sprite.texture = texture
        sprite.position.set(x, y)
        view.addChild(sprite)
      }
      active.add(view)
      glyphCount += view.children.length
      return view
    },
    release(view: DamageView) {
      if (active.has(view)) glyphCount -= view.children.length
      release(view)
    },
    stats: () => ({ active: active.size, glyphCount, freeGroups: groups.length, freeSprites: sprites.length, frames: frames.size }),
    destroy() {
      for (const view of active) release(view)
      for (const node of [...groups, ...sprites]) node.destroy()
      groups.length = sprites.length = glyphCount = 0
      dispose()
      frames.clear()
    },
  }
}

export function drawDamageNumber(
  view: DamageView,
  x: number,
  y: number,
  progress: number,
  zoom = 1,
  lift = 0,
  jitter = 0,
  centerY = false
) {
  const p = view.preset
  const elapsed = progress * p.lifetime
  const a = Math.min(1, elapsed / Math.max(1, p.pop))
  const scale =
    a < 0.55
      ? p.initial + (p.peak - p.initial) * Math.sin(((a / 0.55) * Math.PI) / 2)
      : p.final + (p.peak - p.final) * ((1 - a) / 0.45) ** 2
  view.scale.set((p.height * scale) / view.reference / zoom)
  const baseline = centerY ? (p.height * scale) / 2 : -16
  view.position.set(x + jitter / zoom, y + (baseline - lift - p.float * progress) / zoom)
  view.alpha = Math.min(1, (p.lifetime - elapsed) / Math.max(1, p.fade))
}
