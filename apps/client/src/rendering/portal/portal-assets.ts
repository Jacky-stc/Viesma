import { CanvasSource, Texture } from 'pixi.js'
function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('2D canvas unavailable')
  return { c, ctx }
}
export function portalProceduralTexture(kind: 'line' | 'particle'): Texture {
  const { c, ctx } = canvas(kind === 'line' ? 48 : 32, kind === 'line' ? 256 : 32)
  const pixels = ctx.createImageData(c.width, c.height)
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++) {
      const u = (2 * x) / (c.width - 1) - 1,
        v = (2 * y) / (c.height - 1) - 1
      const cross = Math.exp(-9 * u * u) * (1 - Math.abs(u) ** 8)
      const edge = Math.min(1, (1 - Math.abs(v)) * 4)
      const fade = edge * edge * (3 - 2 * edge)
      const radial = Math.max(0, 1 - Math.hypot(u, v)) ** 1.8
      const a = kind === 'line' ? cross * fade : radial
      const i = (y * c.width + x) * 4
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = 255
      pixels.data[i + 3] = Math.round(a * 255)
    }
  ctx.putImageData(pixels, 0, 0)
  return new Texture({ source: new CanvasSource({ resource: c }) })
}
