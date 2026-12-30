import type { NormalizedMap } from '@viesma/game-data'
import type { Graphics } from 'pixi.js'
import type { ParallaxLayer } from './parallax-layout'

const base = {
  plane: 'background',
  visible: true,
  offsetX: 0,
  offsetY: 0,
  opacity: 1,
  repeatX: true,
  placement: 'map-bottom',
  factorX: 1,
  factorY: 1,
} as const
export const cavernBackground: readonly ParallaxLayer[] = [
  { ...base, assetId: 'cavern-l0', order: 0, placement: 'viewport-cover', repeatX: false, factorX: 0, factorY: 0, scale: 1 },
  { ...base, assetId: 'cavern-l1', order: 10, factorX: 0.1, factorY: 1.05, scale: 1.651, opacity: 0.65 },
  { ...base, assetId: 'cavern-l2', order: 20, factorX: 0.3, factorY: 1.15, scale: 1.751, opacity: 0.7 },
  { ...base, assetId: 'cavern-l3', order: 30, factorX: 0.6, scale: 1.651 },
]

// Texture widths and ridge positions in the original Studio cutouts.
const platforms = {
  small: [210, 36],
  medium: [386, 24],
  large: [498, 40],
} as const

// Decorative clusters are located relative to the support's left edge.
const heights = { theme: 226, plant: 151, rock: 152 } as const
const clusters: Record<string, readonly [number, keyof typeof heights, number][]> = {
  cave_entry: [
    [32, 'theme', 0.54],
    [109, 'rock', 0.29],
    [212, 'plant', 0.22],
    [714, 'rock', 0.34],
    [763, 'theme', 0.32],
  ],
  cave_shelf: [
    [50, 'plant', 0.24],
    [264, 'theme', 0.52],
    [335, 'rock', 0.29],
  ],
  cave_arena: [
    [82, 'rock', 0.29],
    [321, 'plant', 0.24],
    [486, 'theme', 0.45],
    [550, 'rock', 0.23],
    [927, 'plant', 0.31],
  ],
  cave_rise: [
    [150, 'rock', 0.2],
    [227, 'plant', 0.23],
  ],
  cave_terrace: [
    [74, 'theme', 0.4],
    [274, 'rock', 0.3],
  ],
  cave_exit: [
    [44, 'rock', 0.34],
    [85, 'theme', 0.62],
    [218, 'plant', 0.19],
    [454, 'theme', 0.37],
  ],
  cave_crown: [
    [12, 'theme', 0.34],
    [62, 'rock', 0.18],
  ],
  cave_vault: [
    [114, 'plant', 0.22],
    [155, 'theme', 0.3],
  ],
  cave_arch: [[6, 'plant', 0.15]],
}

export function cavernLayers(map: NormalizedMap) {
  const layers = [...cavernBackground]
  function place(name: string, order: number, offsetX: number, offsetY: number, scale: number, tile?: ParallaxLayer['tile']) {
    layers.push({ ...base, placement: 'world', assetId: 'cavern-' + name, order, offsetX, offsetY, scale, repeatX: !!tile, tile })
  }
  for (const {
    id,
    kind,
    bounds: {
      origin: { x, y },
      width,
      height,
    },
  } of map.colliders) {
    if (kind === 'solid') {
      place('ground-fill', 40, x, y + 18, 0.601, { width, height: height - 18, toBottom: true })
      place('ground-surface', 41, x, y - 7, 0.501, { width, height: 71 * 0.501 })
    } else {
      const size = width <= 112 ? 'small' : width <= 168 ? 'medium' : 'large'
      const [pixels, ridge] = platforms[size]
      const scale = width / pixels
      place('platform-' + size, 45, x, y - ridge * scale, scale)
    }
    for (const [dx, name, scale] of clusters[id] ?? []) place(name, 35, x + dx, y + 4 - heights[name] * scale, scale)
  }
  return layers
}

// Static cave fungi are scenery only. Their stems end at the supporting ledge.
export function drawCavernFungi(view: Graphics, map: NormalizedMap) {
  const patches: Record<string, number> = {
    cave_entry: 430,
    cave_shelf: 176,
    cave_arena: 740,
    cave_rise: 50,
    cave_terrace: 363,
    cave_exit: 282,
    cave_bridge: 98,
    cave_crown: 158,
    cave_gallery: 38,
  }
  for (const {
    id,
    bounds: { origin },
  } of map.colliders) {
    const dx = patches[id]
    if (dx === undefined) continue
    for (const [offset, h] of [
      [0, 14],
      [13, 26],
      [29, 18],
    ] as const) {
      const x = origin.x + dx + offset,
        y = origin.y - h
      view.ellipse(x, y, h * 0.85, h * 0.7).fill({ color: 0x59e8ff, alpha: 0.07 })
      view.roundRect(x - h * 0.09, y, h * 0.18, h, 2).fill(0x779bad)
      view.ellipse(x, y, h * 0.43, h * 0.19).fill(0x83faff)
      view
        .moveTo(x - h * 0.45, y)
        .quadraticCurveTo(x, y - h * 0.66, x + h * 0.45, y)
        .fill(0x368cb7)
      view.circle(x - h * 0.1, y - h * 0.18, h * 0.065).fill(0xe6ffff)
    }
  }
}
