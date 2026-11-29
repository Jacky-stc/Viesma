import { Application, Container, Sprite } from 'pixi.js'
import catalog from 'virtual:viesma-assets'
import { createAtlasScope } from '../src/rendering/assets/atlas-scope'
import { indexSprites, visualIds } from '../src/rendering/assets/catalog'
import { createAppearanceCatalog, defaultAppearance, resolveAppearanceLayers } from '../src/rendering/assets/character-appearance'
import { createPaperDollView } from '../src/rendering/assets/paper-doll-view'

const width = 410
const height = 420

function imageFrom(app) {
  const canvas = new globalThis.OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(app.canvas, 0, 0)
  return context.getImageData(0, 0, width, height)
}

function difference(a, b) {
  let changed = 0
  let max = 0
  let aboveOne = 0
  for (let i = 0; i < a.data.length; i += 4) {
    const delta = Math.max(...a.data.subarray(i, i + 4).map((value, j) => Math.abs(value - b.data[i + j])))
    if (delta) changed += 1
    if (delta > 1) aboveOne += 1
    max = Math.max(max, delta)
  }
  return { changed, max, aboveOne }
}

function mirror(image) {
  const data = new globalThis.ImageData(width, height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      const j = (y * width + width - 1 - x) * 4
      data.data.set(image.data.subarray(i, i + 4), j)
    }
  }
  return data
}

function png(imageData, crop) {
  const canvas = globalThis.document.createElement('canvas')
  canvas.width = crop ? crop[2] : imageData.width
  canvas.height = crop ? crop[3] : imageData.height
  canvas.getContext('2d').putImageData(imageData, crop ? -crop[0] : 0, crop ? -crop[1] : 0)
  return canvas.toDataURL('image/png').split(',')[1]
}

function tree(node) {
  if (node instanceof Sprite) return [{ type: 'sprite', visible: node.visible }]
  if (!(node instanceof Container)) return []
  const source = node.renderGroup?.texture?.source
  return [
    { type: 'container', visible: node.visible, ...(source && { target: [source.pixelWidth, source.pixelHeight] }) },
    ...node.children.flatMap(tree),
  ]
}

export async function inspectPaperDoll(clothingId = 'diagnostic-shirt') {
  const app = new Application()
  await app.init({ width, height, resolution: 1, preference: 'webgl', antialias: false, preserveDrawingBuffer: true, autoStart: false })
  const gl = app.renderer.gl
  const gpu = gl.getExtension('WEBGL_debug_renderer_info')
  const sprites = indexSprites(catalog)
  const pose = sprites.get(visualIds.beginnerIdle).sprite.idlePose
  const modular = sprites.get(visualIds.beginnerModular).sprite.modularIdlePose
  const assets = createAtlasScope(sprites, '/', undefined, 'linear')
  const appearances = createAppearanceCatalog(catalog)
  const layers = resolveAppearanceLayers(appearances.select(defaultAppearance))
  const shirt = appearances.selectClothing(clothingId)
  const ids = [visualIds.beginnerIdle, visualIds.beginnerModular, ...Object.values(layers).map(({ spriteId }) => spriteId)]
  if (shirt.fitting) ids.push(shirt.frames[0].upperClothing.spriteId)
  for (const id of ids) assets.prepare(id, true)
  const ready = globalThis.performance.now()
  while (!ids.every((id) => assets.textureAt(id, 'idle', 0))) {
    if (globalThis.performance.now() - ready > 5000) throw new Error('Missing Paper Doll assets')
    await new Promise((resolve) => globalThis.setTimeout(resolve, 20))
  }
  const view = createPaperDollView(assets, pose.pivotPx, modular.boundsPx)
  app.stage.addChild(view.root)

  function render(options, readPixels = true) {
    const { background, scale, x, y, facing = 1, index, useModular, clothing, appearance, calibration } = options
    const frame = pose.frames[index]
    const modularFrame = useModular ? modular.frames[index] : undefined
    app.renderer.background.color = background
    view.draw(
      frame,
      'idle',
      index,
      useModular ? undefined : assets.textureAt(visualIds.beginnerIdle, 'idle', index),
      modularFrame?.drawOrder ?? frame.drawOrder,
      appearance ? layers : undefined,
      x,
      y,
      scale,
      facing,
      modularFrame,
      clothing ? shirt.frames[index] : undefined,
      clothing ? shirt.fitting : undefined,
      calibration
    )
    app.render()
    return readPixels ? imageFrom(app) : undefined
  }

  try {
    if (shirt.fitting) {
      const outfit = { background: 0x333a46, scale: 1, x: width / 2, y: 350, index: 2, useModular: true, clothing: true, appearance: true }
      const crop = [80, 25, 250, 355]
      const images = Object.fromEntries(shirt.frames.map((_, index) => [`hoodie-f${index}`, png(render({ ...outfit, index }), crop)]))
      images['hoodie-details'] = png(render({ ...outfit, index: 0, appearance: false }), [128, 232, 155, 82])
      const left = render(outfit)
      const right = render({ ...outfit, facing: -1 })
      images['hoodie-mirror-left'] = png(left, crop)
      images['hoodie-mirror-right'] = png(right, crop)
      const group = view.root.children[0].children.find((child) => child.isCachedAsTexture)
      const update = group.updateCacheTexture.bind(group)
      let invalidations = 0
      group.updateCacheTexture = () => {
        invalidations += 1
        update()
      }
      const draw = gl.drawElements
      let offscreenDraws = 0
      gl.drawElements = function (...args) {
        if (this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)) offscreenDraws += 1
        draw.apply(this, args)
      }
      for (let tick = 0; tick < 60; tick += 1) {
        await new Promise((resolve) => globalThis.requestAnimationFrame(resolve))
        render({ ...outfit, x: 190 + tick / 2, y: 340 + tick / 4, scale: 0.8 + tick / 150, facing: tick % 2 ? 1 : -1 }, false)
      }
      const positionOnly = { frames: 60, invalidations, offscreenDraws }
      const calibration = { xPx: 2.5, yPx: -3, scale: 1.08 }
      const changes = {}
      for (const [key, options] of [
        ['frame', { ...outfit, index: 1 }],
        ['calibration', { ...outfit, index: 1, calibration }],
        ['hide', { ...outfit, index: 1, clothing: false }],
        ['show', { ...outfit, index: 1 }],
      ]) {
        const initial = invalidations
        const initialDraws = offscreenDraws
        render(options, false)
        changes[key] = { invalidations: invalidations - initial, offscreenDraws: offscreenDraws - initialDraws }
      }
      const fittedLeft = render({ ...outfit, calibration })
      const fittedRight = render({ ...outfit, calibration, facing: -1 })
      return {
        images,
        metrics: {
          gpu: gpu ? gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
          positionOnly,
          changes,
          textureTree: tree(view.root),
          mirror: difference(mirror(left), right),
          calibratedMirror: difference(mirror(fittedLeft), fittedRight),
        },
      }
    }
    const comparison = []
    const images = {}
    let originalTree, modularTree
    for (const [name, background] of [
      ['black', 0],
      ['white', 0xffffff],
    ]) {
      for (const scale of [0.625, 1.25]) {
        for (let index = 0; index < 4; index += 1) {
          const options = { background, scale, x: 205.25, y: 364.375, index }
          const original = render(options)
          originalTree ??= tree(view.root)
          const layered = render({ ...options, useModular: true })
          modularTree ??= tree(view.root)
          comparison.push({ name, ...options, ...difference(original, layered) })
          if (scale === 1.25) {
            const crop = [94, 34, 230, 333]
            images[`gpu-${name}-f${index}-original`] = png(original, crop)
            images[`gpu-${name}-f${index}-modular`] = png(layered, crop)
          }
        }
      }
    }

    const options = { background: 0x333a46, scale: 1, x: width / 2, y: 350, index: 2, useModular: true }
    const coverage = []
    const pixels = [
      { name: 'far sleeve over far arm', point: [168, 234], color: [30, 196, 243] },
      { name: 'shirt in front of far sleeve overlap', point: [176, 235], color: [204, 51, 146] },
      { name: 'near sleeve over near arm', point: [221, 235], color: [80, 219, 92] },
      { name: 'near arm in front of the shirt', point: [210, 253] },
      { name: 'foremost exposed palm', point: [239, 257] },
      { name: 'far exposed palm', point: [153, 258] },
    ]
    function pixel(image, [x, y]) {
      const index = ((y + options.y - 320) * width + (x + options.x - 192)) * 4
      return [...image.data.subarray(index, index + 3)]
    }
    for (let index = 0; index < 4; index += 1) {
      const naked = render({ ...options, index })
      const dressed = render({ ...options, index, clothing: true })
      if (index === 0) {
        for (const { name, point, color } of pixels) {
          coverage.push({ name, point, color, before: pixel(naked, point), after: pixel(dressed, point) })
        }
        images['shirt-occlusion'] = png(dressed, [144, 234, 135, 72])
      }
      images[`full-appearance-f${index}`] = png(render({ ...options, index, clothing: true, appearance: true }), [80, 25, 250, 355])
    }
    const left = render({ ...options, clothing: true, appearance: true })
    const dressedTree = tree(view.root)
    const right = render({ ...options, clothing: true, appearance: true, facing: -1 })
    images['mirror-left'] = png(left, [80, 25, 250, 355])
    images['mirror-right'] = png(right, [80, 25, 250, 355])
    return {
      images,
      metrics: {
        gpu: gpu ? gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        comparison,
        mirror: difference(mirror(left), right),
        coverage,
        originalTree,
        modularTree,
        dressedTree,
      },
    }
  } finally {
    app.destroy({ removeView: true }, { children: true, context: true })
    assets.destroy()
  }
}
