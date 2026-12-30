import { chromium } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'
const file = process.argv[2] ?? 'art/source/damage/Gemini_Generated_Image_10c4f5d3af997ae7.png'
const id = process.argv[3] ?? 'default-gold'
if (!/^[a-z0-9-]+$/.test(id)) throw Error('Invalid skin ID')
const dir = 'apps/client/src/rendering/' + id
const proof = 'docs/evidence/damage/' + id
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const { atlas, comparison, sheet, manifest } = await page.evaluate(
    async ([src, id]) => {
      const image = new globalThis.Image()
      image.src = src
      await image.decode()
      if (image.width !== 1024 || image.height !== 1024) throw Error('Expected 1024 square')
      function surface(w, h) {
        const canvas = globalThis.document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        return canvas.getContext('2d', { willReadFrequently: true })
      }
      const cell = surface(256, 256),
        atlas = surface(960, 768),
        comparison = surface(1024, 1792),
        sheet = surface(960, 768)
      for (const ctx of [comparison, sheet]) {
        ctx.fillStyle = '#516071'
        ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
      }
      const glyphs = {}
      for (const [index, key] of [...'0123456789+-,', 'MISS'].entries()) {
        const x = (index % 4) * 256,
          y = Math.floor(index / 4) * 256
        cell.clearRect(0, 0, 256, 256)
        cell.drawImage(image, x, y, 256, 256, 0, 0, 256, 256)
        const pixels = cell.getImageData(0, 0, 256, 256)
        const data = pixels.data
        const alpha = (i) => data[i * 4 + 3]
        const seen = new Uint8Array(65536)
        let left = 256,
          right = 0,
          top = 256,
          bottom = 0,
          removed = 0,
          transparent = 0
        // Keep connected antialias fringes and shadows only on components with a saturated core.
        for (let i = 0; i < seen.length; i++) {
          if (!alpha(i)) transparent++
          if (seen[i]) continue
          if (alpha(i) < 3) {
            data[i * 4 + 3] = 0
            continue
          }
          const queue = [i]
          seen[i] = 1
          let core = 0
          for (const p of queue) {
            if (
              alpha(p) > 150 &&
              Math.max(data[4 * p], data[4 * p + 1], data[4 * p + 2]) - Math.min(data[4 * p], data[4 * p + 1], data[4 * p + 2]) > 70
            )
              core++
            for (const d of [-257, -256, -255, -1, 1, 255, 256, 257]) {
              const q = p + d
              if (!seen[q] && Math.abs((q % 256) - (p % 256)) <= 1 && alpha(q) >= 3) {
                seen[q] = 1
                queue.push(q)
              }
            }
          }
          if (core < 40) {
            removed += queue.length
            for (const p of queue) data[p * 4 + 3] = 0
            continue
          }
          for (const p of queue) {
            left = Math.min(left, p % 256)
            right = Math.max(right, p % 256)
            top = Math.min(top, p >> 8)
            bottom = Math.max(bottom, p >> 8)
          }
        }
        const width = right - left + 1,
          height = bottom - top + 1
        if (!transparent || width < 1 || width > 232 || height > 184)
          throw Error(key + ' invalid alpha/bounds ' + [width, height, transparent])
        cell.putImageData(pixels, 0, 0)
        const frame = { x: (index % 4) * 240 + 4, y: Math.floor(index / 4) * 192 + 4, width, height }
        atlas.drawImage(cell.canvas, left, top, width, height, frame.x, frame.y, width, height)
        const cx = (index % 2) * 512,
          cy = Math.floor(index / 2) * 256
        comparison.drawImage(image, x, y, 256, 256, cx, cy, 256, 256)
        comparison.drawImage(cell.canvas, cx + 256, cy)
        glyphs[key] = {
          id: key,
          frame,
          original: { width: 256, height: 256 },
          trim: { x: left, y: top },
          advance: width,
          bearingX: 0,
          removed,
        }
      }
      const referenceHeight = Math.max(...[...'0123456789'].map((k) => glyphs[k].frame.height))
      for (const [i, g] of Object.values(glyphs).entries()) {
        const h = g.frame.height
        g.bearingY = g.id === ',' ? Math.round(h * 0.55) : ['+', '-'].includes(g.id) ? Math.round((referenceHeight + h) / 2) : h
        g.baseline = g.trim.y + g.bearingY
        const { x, y, width } = g.frame
        sheet.drawImage(atlas.canvas, x, y, width, h, (i % 4) * 240 + (240 - width) / 2, Math.floor(i / 4) * 192 + (192 - h) / 2, width, h)
      }
      const encode = (ctx) => ctx.canvas.toDataURL().split(',')[1]
      return {
        atlas: encode(atlas),
        comparison: encode(comparison),
        sheet: encode(sheet),
        manifest: { id, schemaVersion: 1, atlas: 'damage-' + id, referenceHeight, spacing: -2, glyphs },
      }
    },
    ['data:image/' + (file.endsWith('.webp') ? 'webp' : 'png') + ';base64,' + readFileSync(file, 'base64'), id]
  )
  for (const path of [dir, proof]) mkdirSync(path, { recursive: true })
  for (const [path, data] of [
    ['content/assets/images/damage-' + id, atlas],
    [proof + '/comparison', comparison],
    [proof + '/sheet', sheet],
  ])
    writeFileSync(path + '.png', Buffer.from(data, 'base64'))
  writeFileSync(dir + '/manifest.json', JSON.stringify(manifest, null, 2) + '\n')
} finally {
  await browser.close()
}
