import { Rectangle, Texture, TextureSource } from 'pixi.js'
import { expect, test, vi } from 'vitest'
import { createAtlasScope } from '../src/rendering/assets/atlas-scope.ts'
import { beginnerStates, indexSprites, visualIds } from '../src/rendering/assets/catalog.ts'
import {
  createAppearanceCatalog,
  defaultAppearance,
  resolveAppearanceLayers,
  resolveWeaponLayers,
} from '../src/rendering/assets/character-appearance.ts'
import { createPaperDollView } from '../src/rendering/assets/paper-doll-view.ts'
import { createBeginnerView } from '../src/rendering/assets/sprite-views.ts'
import {
  beginnerV2PreviewHeights,
  characterPreviewHeights,
  defaultCharacterPreview,
  defaultGameplayCharacter,
  diagnosticSpriteId,
} from '../src/rendering/character-preview.ts'
import { loadProjectAssets } from '../tools/asset-project.ts'

test('V2 draws Lavender Long 01 and Lavender Face 01 with the static body scale, movement and mirror', async () => {
  const { catalog } = loadProjectAssets(false, true)
  const { beginnerV2 } = catalog
  const entries = indexSprites(catalog)
  const { idlePose } = entries.get(visualIds.beginnerIdle).sprite
  const { modularIdlePose } = entries.get(visualIds.beginnerModular).sprite
  const order = ['head', 'farArm', 'farLeg', 'nearLeg', 'torso', 'nearArm']
  const styledOrder = ['backHair', ...order, 'face', 'frontHair']
  expect(beginnerV2).toMatchObject({
    pivotPx: { x: 256, y: 468 },
    heightPx: 425,
    body: { drawOrder: styledOrder, boundsPx: { x: 191, y: 41, width: 117, height: 429 } },
    hair: { appearanceId: 'lavender-long-01', label: 'Lavender Long 01' },
    face: { appearanceId: 'lavender-face-01', label: 'Lavender Face 01', layer: { offsetPx: { x: 231, y: 85 } } },
  })
  expect(order.map((slot) => beginnerV2.body.layers[slot].offsetPx)).toEqual([
    { x: 201, y: 43 },
    { x: 256, y: 134 },
    { x: 248, y: 232 },
    { x: 210, y: 232 },
    { x: 211, y: 126 },
    { x: 193, y: 137 },
  ])
  const atlas = entries.get(beginnerV2.face.layer.spriteId).atlas
  const source = new TextureSource({ width: atlas.width, height: atlas.height })
  const textures = new Map()
  const destroy = vi.fn(() => {
    for (const texture of textures.values()) texture.destroy()
    source.destroy()
  })
  const load = vi.fn(async ({ id }) =>
    id === 'beginner-v2-atlas'
      ? {
          frame(rect) {
            if (!textures.has(rect))
              textures.set(rect, new Texture({ source, frame: new Rectangle(rect.x, rect.y, rect.width, rect.height) }))
            return textures.get(rect)
          },
          destroy,
        }
      : { frame: () => Texture.WHITE, destroy() {} }
  )
  const assets = createAtlasScope(entries, '/', load)
  const view = createBeginnerView({ width: 24, height: 48 }, assets, idlePose, modularIdlePose, undefined, undefined, beginnerV2)
  const frame = { state: 'idle', position: { x: 100, y: 250 }, facing: 'right', visualTick: 0 }
  const preview = { ...defaultCharacterPreview, mode: 'modular-v2', height: 180, modularBody: true, pose: 'staff-cast' }
  const appearance = resolveAppearanceLayers(createAppearanceCatalog(catalog).select(defaultAppearance))
  view.draw(frame, preview, 'right', appearance)
  expect(view.appearance.pose).toBe('vector')
  await vi.waitFor(() => expect(assets.textureAt(beginnerV2.body.layers.head.spriteId, 'idle', 0)).toBeDefined())
  for (const height of beginnerV2PreviewHeights) {
    for (const state of beginnerStates) {
      for (const facing of ['right', 'left']) {
        const move = state === 'run' ? 32 : 0
        const footX = 112 + move
        const mirror = facing === 'right' ? 1 : -1
        const scale = height / 425
        view.draw(
          { ...frame, position: { x: frame.position.x + move, y: frame.position.y }, state, visualTick: 93 },
          { ...preview, height },
          facing,
          appearance
        )
        const [doll] = view.root.children.slice(2)
        const [stack] = doll.children
        const [backHair, parts, face, frontHair] = stack.children
        expect(view.appearance).toMatchObject({ pose: 'neutral', frameIndex: 0, order: styledOrder.join(' → '), facing })
        expect(doll.position).toMatchObject({ x: footX, y: 298 })
        expect(stack.scale).toMatchObject({ x: scale * mirror, y: scale })
        expect(parts.children.map(({ texture }) => texture)).toEqual(
          order.map((slot) => assets.textureAt(beginnerV2.body.layers[slot].spriteId, 'idle', 0))
        )
        for (const [layer, sprite, x, y, width, height] of [
          [beginnerV2.hair.layers.backHair, backHair, 168, 42, 151, 205],
          [beginnerV2.face.layer, face, 231, 85, 54, 40],
          [beginnerV2.hair.layers.frontHair, frontHair, 204, 31, 97, 147],
        ]) {
          expect(sprite.texture).toBe(assets.textureAt(layer.spriteId, 'idle', 0))
          expect(sprite.texture.frame).toMatchObject({ width, height })
          const corner = sprite.toGlobal({ x: 0, y: 0 })
          expect(corner.x).toBeCloseTo(footX + (x - 256) * scale * mirror, 8)
          expect(corner.y).toBeCloseTo(298 + (y - 468) * scale, 8)
        }
        const [head, , , nearLeg] = parts.children
        expect(head.toGlobal({ x: 0, y: 0 }).y).toBeCloseTo(298 - height, 8)
        const sole = nearLeg.toGlobal({ x: 46, y: nearLeg.texture.height })
        expect(sole.x).toBeCloseTo(footX, 8)
        expect(sole.y).toBeCloseTo(298, 8)
      }
    }
  }
  view.draw(frame, { ...preview, showV2Face: false })
  expect(view.appearance).toMatchObject({
    order: ['backHair', ...order, 'frontHair'].join(' → '),
    backHairVisible: true,
    faceVisible: false,
    frontHairVisible: true,
  })
  view.draw(frame, { ...preview, showV2Hair: false })
  expect(view.appearance).toMatchObject({
    order: [...order, 'face'].join(' → '),
    backHairVisible: false,
    faceVisible: true,
    frontHairVisible: false,
  })
  view.draw(frame, { ...preview, showV2Hair: false, showV2Face: false })
  expect(view.appearance.order).toBe(order.join(' → '))
  const [bareDoll] = view.root.children.slice(2)
  const [bareStack] = bareDoll.children
  expect(bareDoll.position).toMatchObject({ x: 112, y: 298 })
  expect(bareStack.scale).toMatchObject({ x: 180 / 425, y: 180 / 425 })
  expect(load.mock.calls.map(([atlas]) => atlas.id)).toEqual(['beginner-v2-atlas'])
  assets.prepare(visualIds.beginnerIdle)
  await vi.waitFor(() => expect(assets.textureAt(visualIds.beginnerIdle, 'idle', 0)).toBe(Texture.WHITE))
  view.draw(frame, { ...defaultCharacterPreview, mode: 'paper-doll' })
  expect(view.appearance).toMatchObject({ order: 'baseBody', pose: 'idle' })
  const [v1Body] = view.root.children[2].children[0].children
  expect(v1Body.position).toMatchObject({ x: -184, y: -312 })
  view.draw(frame, preview)
  expect(view.appearance.order).toBe(styledOrder.join(' → '))
  view.root.destroy({ children: true, context: true })
  assets.destroy()
  expect(destroy).toHaveBeenCalledOnce()
})

test('Training Sword shares one trimmed texture and draws between the torso and near arm in the modular body cache', async () => {
  const { catalog } = loadProjectAssets(false, true)
  const registered = indexSprites(catalog)
  const { idlePose } = registered.get(visualIds.beginnerIdle).sprite
  const { modularIdlePose } = registered.get(visualIds.beginnerModular).sprite
  const { atlas } = registered.get('training-sword-01')
  const part = createAppearanceCatalog(catalog).selectWeapon('training-sword-01')
  const texture = new Texture({ source: new TextureSource({ width: 64, height: 154 }) })
  const destroy = vi.fn(() => texture.destroy(true))
  const createFrame = vi.fn(() => texture)
  const load = vi.fn(async ({ id }) => (id === atlas.id ? { frame: createFrame, destroy } : { frame: () => Texture.WHITE, destroy() {} }))
  const scope = createAtlasScope(registered, '/', load)
  const local = createBeginnerView({ width: 24, height: 48 }, scope, idlePose, modularIdlePose)
  const remote = createBeginnerView({ width: 24, height: 48 }, scope, idlePose, modularIdlePose)
  for (const id of [visualIds.beginnerIdle, visualIds.beginnerBaseBody, visualIds.beginnerModular, part.spriteId]) scope.prepare(id, true)
  await vi.waitFor(() => expect(scope.textureAt(part.spriteId, 'idle', 0)).toBe(texture))
  const weapon = { ...defaultCharacterPreview.weapon, id: part.appearanceId }
  const preview = { ...defaultCharacterPreview, mode: 'paper-doll', modularBody: true, weapon }
  const layers = resolveWeaponLayers(part, weapon)
  const frame = { state: 'idle', position: { x: 100, y: 250 }, facing: 'left', visualTick: 0 }
  const draw = (view, index, facing, state = frame.state, appearance = layers, x = 100) => {
    view.draw(
      { ...frame, state, position: { ...frame.position, x } },
      { ...preview, idle: { ...preview.idle, frame: index } },
      facing,
      appearance
    )
  }
  const group = (view) => view.root.children[2].children[0]
  const bodyCacheFor = (view) => group(view).children.find((child) => child.isCachedAsTexture)
  const sword = (view) =>
    [...group(view).children, ...bodyCacheFor(view).children].find((child) => child.texture === texture && child.visible)
  for (const [index, pose] of idlePose.frames.entries()) {
    draw(local, index, 'left')
    draw(remote, index, 'right')
    const left = sword(local)
    const right = sword(remote)
    const anchor = pose.attachments.mainHand
    expect(left.position).toMatchObject({ x: anchor.x - idlePose.pivotPx.x + part.defaultCalibration.xPx })
    expect(left.position.y).toBeCloseTo(anchor.y - idlePose.pivotPx.y + part.defaultCalibration.yPx, 8)
    expect(left.pivot).toMatchObject(part.originPx)
    expect(left.angle).toBeCloseTo(anchor.rotationDeg + part.defaultCalibration.rotationDeg - part.nativeAxisDeg, 8)
    expect(right.texture).toBe(left.texture)
    expect(left.toGlobal(part.bladeTipPx).x + right.toGlobal(part.bladeTipPx).x).toBeCloseTo(224, 7)
    expect(left.toGlobal(part.bladeTipPx).y).toBeCloseTo(right.toGlobal(part.bladeTipPx).y, 7)
    expect(local.layerOrder).toBe(`F${index} · farArm → farLeg → nearLeg → torso → weaponBack → nearArm → head`)
    expect(bodyCacheFor(local).getChildIndex(left)).toBe(4)
    const tip = bodyCacheFor(local).toLocal(part.bladeTipPx, left)
    expect(bodyCacheFor(local).boundsArea.contains(tip.x, tip.y)).toBe(true)
    expect(left.scale.x).toBeCloseTo((1.03 * 64) / 48)
  }
  draw(local, 0, 'left')
  const bodyCache = bodyCacheFor(local)
  const inval = vi.spyOn(bodyCache, 'updateCacheTexture')
  draw(local, 0, 'right', 'idle', layers, 120)
  expect(inval).not.toHaveBeenCalled()
  for (const [length, factor] of [
    [36, 0.75],
    [48, 1],
    [64, 4 / 3],
  ]) {
    draw(local, 0, 'left', 'idle', resolveWeaponLayers(part, { ...weapon, lengthWorldUnits: length, slot: 'weaponFront' }))
    expect(sword(local).scale).toMatchObject({ x: 1.03 * factor, y: 1.03 * factor })
    expect(local.layerOrder).toContain('head → weaponFront')
  }
  draw(local, 0, 'left', 'idle', resolveWeaponLayers(part, { ...weapon, visible: false }))
  expect(local.appearance.weapon).toBeUndefined()
  expect(inval).toHaveBeenCalledTimes(1)
  draw(local, 0, 'left')
  const neutralGrip = local.appearance.weapon.grip
  for (const state of ['run', 'jump', 'attack', 'hurt']) {
    draw(local, 3, 'left', state)
    expect(local.appearance).toMatchObject({ renderState: state, pose: 'neutral', frameIndex: 0, weapon: { grip: neutralGrip } })
  }
  expect(load.mock.calls.filter(([requested]) => requested.id === atlas.id)).toHaveLength(1)
  expect([...new Set(createFrame.mock.calls.map(([rect]) => rect))]).toEqual([{ x: 2, y: 2, width: 64, height: 154 }])
  local.root.destroy({ children: true, context: true })
  expect(sword(remote).texture).toBe(texture)
  remote.root.destroy({ children: true, context: true })
  scope.destroy()
  expect(destroy).toHaveBeenCalledTimes(1)
})

const sprites = indexSprites(loadProjectAssets().catalog)

test('Thorn Staff is above the cached body and clothing and only below the separate near arm sprite', async () => {
  const { catalog } = loadProjectAssets(false, true)
  const registered = indexSprites(catalog)
  const { idlePose } = registered.get(visualIds.beginnerIdle).sprite
  const { modularIdlePose } = registered.get(visualIds.beginnerModular).sprite
  const appearance = createAppearanceCatalog(catalog)
  const weapon = appearance.selectStaff(catalog.staffCast.weaponAppearanceId)
  const hoodie = appearance.selectClothing('hoodie-01')
  const hair = resolveAppearanceLayers(appearance.select(defaultAppearance))
  const scope = createAtlasScope(registered, '/', async (atlas) => {
    const source = new TextureSource({ width: atlas.width, height: atlas.height })
    const frames = new Map()
    return {
      frame(rect) {
        if (!frames.has(rect)) {
          frames.set(rect, new Texture({ source, frame: new Rectangle(rect.x, rect.y, rect.width, rect.height) }))
        }
        return frames.get(rect)
      },
      destroy() {
        for (const texture of frames.values()) texture.destroy()
        source.destroy()
      },
    }
  })
  const view = createBeginnerView({ width: 24, height: 48 }, scope, idlePose, modularIdlePose, undefined, {
    clip: catalog.staffCast,
    weapon,
  })
  scope.prepare(visualIds.beginnerIdle, true)
  const preview = { ...defaultCharacterPreview, mode: 'paper-doll', pose: 'staff-cast' }
  const frame = { state: 'idle', position: { x: 100, y: 250 }, facing: 'left', visualTick: 0 }
  try {
    await vi.waitFor(() => {
      view.draw(frame, preview, 'left', hair, hoodie)
      expect(view.appearance.order).toContain('nearSleeve')
      expect(view.appearance.order).toMatch(/frontHair → weaponBack → nearArm$/)
    })
    const layersRoot = view.root.children[2].children[0]
    const texture = (id) => scope.textureAt(id, 'idle', 0)
    const staffIndex = layersRoot.children.findIndex((child) => child.texture === texture(weapon.spriteId))
    const hairIndex = layersRoot.children.findIndex((child) => child.texture === texture(hair.frontHair.spriteId))
    const armIndex = layersRoot.children.findIndex((child) => child.texture === texture(modularIdlePose.frames[0].layers.nearArm.spriteId))
    const bodyIndex = layersRoot.children.findIndex((child) => child.isCachedAsTexture)
    expect(hairIndex).toBeGreaterThan(bodyIndex)
    expect(staffIndex).toBeGreaterThan(hairIndex)
    expect(armIndex).toBe(staffIndex + 1)
    expect(layersRoot.children[bodyIndex].children.some((child) => child.texture === texture(hoodie.frames[0].nearSleeve.spriteId))).toBe(
      true
    )

    function drawAt(visualTick, staffCast) {
      return view.draw({ ...frame, visualTick }, { ...preview, staffCast: { ...preview.staffCast, ...staffCast } }, 'left', hair, hoodie)
    }

    const flameTextures = [0, 1, 2, 3].map((index) => scope.textureAt('staff-flame-01', 'charge', index))
    expect(flameTextures.every(Boolean)).toBe(true)
    const flame = () => view.root.children.find((child) => flameTextures.includes(child.texture) && child.visible)?.texture
    expect(drawAt(0, { frame: 1 })).toBe(false)
    expect(drawAt(2, { frame: 1 })).toBe(false)
    expect(flame()).toBe(flameTextures[3])

    const request = (timing) => ({ playRequest: { timing } })
    expect(drawAt(3, request('source'))).toBe(false)
    expect(view.staffCastPlaying).toBe(true)
    expect(view.staffDiagnostics.index).toBe(0)
    expect(flame()).toBe(flameTextures[0])
    expect(drawAt(12, request('candidate'))).toBe(false)
    expect(view.staffDiagnostics.index).toBe(0)
    expect(flame()).toBe(flameTextures[1])
    expect(drawAt(13, request('source'))).toBe(true)
    expect(view.staffDiagnostics.index).toBe(1)
    expect(flame()).toBe(flameTextures[2])
    expect(drawAt(14, request('candidate'))).toBe(false)
    expect(drawAt(23, request('source'))).toBe(false)
    expect(view.staffDiagnostics.index).toBe(2)
    expect(flame()).toBeUndefined()

    const ignored = request('candidate')
    expect(drawAt(24, ignored)).toBe(false)
    expect(view.staffDiagnostics.index).toBe(2)
    expect(drawAt(33, ignored)).toBe(false)
    expect(view.staffDiagnostics.index).toBe('idle')
    expect(view.staffCastPlaying).toBe(false)

    expect(drawAt(33, request('candidate'))).toBe(false)
    expect(drawAt(36, request('source'))).toBe(false)
    expect(view.staffDiagnostics.index).toBe(0)
    expect(drawAt(37, request('source'))).toBe(true)
    expect(view.staffDiagnostics.index).toBe(1)
    expect(flame()).toBe(flameTextures[2])
    expect(drawAt(38, request('candidate'))).toBe(false)
    expect(drawAt(40, request('source'))).toBe(false)
    expect(view.staffDiagnostics.index).toBe(2)
    expect(flame()).toBeUndefined()

    const replay = request('candidate')
    expect(drawAt(47, replay)).toBe(false)
    expect(view.staffDiagnostics.index).toBe(0)
    expect(drawAt(54, replay)).toBe(true)
    expect(view.staffDiagnostics.index).toBe(2)
    expect(drawAt(55, replay)).toBe(false)
    view.draw({ ...frame, visualTick: 56 }, { ...preview, pose: 'idle' }, 'left', hair, hoodie)
    expect(view.staffCastPlaying).toBe(false)
    expect(drawAt(57, replay)).toBe(false)
    expect(view.staffDiagnostics.index).toBe('idle')
    const newCast = request('candidate')
    expect(drawAt(58, newCast)).toBe(false)
    expect(view.staffCastPlaying).toBe(true)
    view.cancelStaffCast(newCast.playRequest)
    expect(drawAt(64, newCast)).toBe(false)
    expect(view.staffDiagnostics.index).toBe('idle')

    const cast = { ...frame, state: 'attack', attackKind: 'fire-burst' }
    const sword = appearance.selectWeapon('training-sword-01')
    const normalLayers = {
      ...hair,
      ...resolveWeaponLayers(sword, { visible: true, slot: null, lengthWorldUnits: null, calibration: null }),
    }
    view.draw(frame, defaultGameplayCharacter, 'left', normalLayers)
    await vi.waitFor(() => {
      view.draw(frame, defaultGameplayCharacter, 'left', normalLayers)
      expect(view.appearance.weapon).toBeDefined()
    })
    const normalWeapon = view.appearance.weapon
    for (const [tick, index, hasFlame] of [
      [0, 0, true],
      [3.99, 0, true],
      [4, 1, true],
      [6.99, 1, true],
      [7, 2, false],
      [13.99, 2, false],
    ]) {
      const visualFrame = { ...cast, attackElapsedTicks: tick, visualTick: 200 + tick }
      expect(view.draw(visualFrame, defaultGameplayCharacter, 'left', normalLayers)).toBe(false)
      const left = view.staffDiagnostics
      expect(left).toMatchObject({ index, flame: hasFlame, slot: 'weaponBack', lengthWorldUnits: 100 })
      expect(view.staffCastPlaying).toBe(false)
      if (hasFlame) {
        const flameSprite = view.root.children.find((child) => child.visible && flameTextures.includes(child.texture))
        expect(flameSprite.position).toMatchObject(left.castOrigin)
        expect(flameSprite.width).toBe(120)
        expect(flameSprite.height).toBe(120)
      }
      view.draw(visualFrame, defaultGameplayCharacter, 'right', normalLayers)
      const right = view.staffDiagnostics
      expect(right.textureUid).toEqual(left.textureUid)
      for (const anchor of ['grip', 'castOrigin']) {
        expect(left[anchor].x + right[anchor].x).toBeCloseTo(left.foot.x * 2)
        expect(right[anchor].y).toBeCloseTo(left[anchor].y)
      }
    }
    view.draw(frame, defaultGameplayCharacter, 'left', normalLayers)
    expect(view.staffDiagnostics).toBeUndefined()
    expect(flame()).toBeUndefined()
    expect(view.appearance.weapon).toEqual(normalWeapon)

    const gameplay = { ...defaultGameplayCharacter, pose: 'attack' }
    const combatView = createBeginnerView({ width: 24, height: 48 }, scope, idlePose, modularIdlePose, catalog.beginnerAttack, {
      clip: catalog.staffCast,
      weapon,
    })
    try {
      const attackLayers = catalog.beginnerAttack.map(() => normalLayers)
      await vi.waitFor(() => {
        combatView.draw(
          { ...cast, attackKind: 'melee', attackElapsedTicks: 4 },
          gameplay,
          'left',
          normalLayers,
          undefined,
          undefined,
          attackLayers
        )
        expect(combatView.appearance).toMatchObject({ pose: 'attack', frameIndex: 1 })
      })
      combatView.draw({ ...cast, attackElapsedTicks: 4 }, gameplay, 'left', normalLayers)
      expect(combatView.appearance).toMatchObject({ pose: 'staff-cast', frameIndex: 1 })
      combatView.draw({ ...frame, state: 'hurt' }, gameplay, 'left', normalLayers)
      expect(combatView.staffDiagnostics).toBeUndefined()
    } finally {
      combatView.root.destroy({ children: true, context: true })
    }
  } finally {
    view.root.destroy({ children: true, context: true })
    scope.destroy()
  }
})

test('Hoodie 01 calibrates every part together and stays hidden if a required sleeve is unavailable', async () => {
  const { catalog } = loadProjectAssets(false, true)
  const development = indexSprites(catalog)
  const { idlePose } = development.get(visualIds.beginnerIdle).sprite
  const { modularIdlePose } = development.get(visualIds.beginnerModular).sprite
  const wardrobe = createAppearanceCatalog(catalog)
  const hoodie = wardrobe.selectClothing('hoodie-01')
  const load = vi.fn(async () => ({ frame: () => Texture.WHITE, destroy() {} }))
  const scope = createAtlasScope(development, '/', load)
  scope.prepare(visualIds.beginnerIdle)
  const view = createBeginnerView({ width: 24, height: 48 }, scope, idlePose, modularIdlePose)
  const frame = { state: 'idle', facing: 'left', visualTick: 0, position: { x: 100, y: 250 } }
  const preview = { ...defaultCharacterPreview, mode: 'paper-doll', modularBody: true, idle: { ...defaultCharacterPreview.idle, frame: 2 } }
  view.draw(frame, preview, 'left', undefined, hoodie)
  await Promise.resolve()
  view.draw(frame, preview, 'left', undefined, hoodie)
  expect(view.appearance.order).not.toContain('Sleeve')
  const readTexture = scope.textureAt
  const read = vi
    .spyOn(scope, 'textureAt')
    .mockImplementation((id, clip, index) => (id === 'beginner-hoodie-01-near-sleeve' ? undefined : readTexture(id, clip, index)))
  await Promise.resolve()
  view.draw(frame, preview, 'left', undefined, hoodie)
  expect(view.appearance.order).not.toMatch(/Sleeve|upperClothing/)
  read.mockImplementation(readTexture)
  const calibration = { xPx: 2.5, yPx: -4, scale: 1.08 }
  view.draw(frame, preview, 'right', undefined, hoodie, calibration)
  expect(view.appearance.order).toBe('farArm → farSleeve → farLeg → nearLeg → torso → upperClothing → nearArm → nearSleeve → head')
  const layersRoot = view.root.children[2].children[0]
  const group = layersRoot.children.find((layer) => layer.isCachedAsTexture)
  const dirty = vi.spyOn(group, 'updateCacheTexture')
  for (const [slot, index] of [
    ['farSleeve', 1],
    ['upperClothing', 5],
    ['nearSleeve', 7],
  ]) {
    const layer = hoodie.frames[2][slot]
    const sprite = group.children[index]
    expect(read).toHaveBeenCalledWith(layer.spriteId, 'idle', 2)
    expect(sprite.position.x).toBeCloseTo(191 + (layer.offsetPx.x - 191) * 1.08 + 2.5 - 192)
    expect(sprite.position.y).toBeCloseTo(229 + (layer.offsetPx.y - 229) * 1.08 - 4 - 320)
  }
  expect(layersRoot.scale.x).toBe(-0.3125)
  view.draw({ ...frame, position: { x: 236, y: 254 } }, preview, 'left', undefined, hoodie, calibration)
  expect(dirty).not.toHaveBeenCalled()
  view.draw({ ...frame, state: 'attack' }, preview, 'left', undefined, hoodie, hoodie.fitting.defaultCalibration)
  expect(view.appearance).toMatchObject({ frameIndex: 0, pose: 'neutral' })
  expect(read).toHaveBeenCalledWith('beginner-hoodie-01-near-sleeve', 'idle', 0)
  expect(dirty).toHaveBeenCalledTimes(1)
  const peer = createBeginnerView({ width: 24, height: 48 }, scope, idlePose, modularIdlePose)
  peer.draw({ ...frame, state: 'run' }, preview, 'left', undefined, hoodie)
  expect(peer.appearance).toMatchObject({ frameIndex: 0, pose: 'neutral', order: view.appearance.order })
  expect(load.mock.calls.filter(([atlas]) => atlas.id === 'beginner-hoodie-01-atlas')).toHaveLength(1)
  peer.root.destroy({ children: true })
  view.root.destroy({ children: true })
  scope.destroy()
})

test('the modular body and shirt share the selected Idle index and fall back as a complete body', async () => {
  const { catalog } = loadProjectAssets(false, true)
  const development = indexSprites(catalog)
  const { idlePose } = development.get(visualIds.beginnerIdle).sprite
  const { modularIdlePose } = development.get(visualIds.beginnerModular).sprite
  const catalogAppearance = createAppearanceCatalog(catalog)
  const layers = resolveAppearanceLayers(catalogAppearance.select(defaultAppearance))
  const shirt = catalogAppearance.selectClothing('diagnostic-shirt')
  const scope = createAtlasScope(development, '/', async () => ({ frame: () => Texture.WHITE, destroy() {} }))
  const textureAt = scope.textureAt
  const resolve = vi.spyOn(scope, 'textureAt')
  const frame = { state: 'idle', facing: 'left', visualTick: 0, position: { x: 100, y: 250 } }
  const preview = { ...defaultCharacterPreview, mode: 'paper-doll', modularBody: true, idle: { ...defaultCharacterPreview.idle, frame: 2 } }
  const view = createBeginnerView({ width: 24, height: 48 }, scope, idlePose, modularIdlePose)
  scope.prepare(visualIds.beginnerIdle)
  scope.prepare(visualIds.beginnerBaseBody)
  view.draw(frame, preview, 'left', layers, shirt)
  await Promise.resolve()

  resolve.mockImplementation((id, clip, index) => (id === 'beginner-modular-far-arm' ? undefined : textureAt(id, clip, index)))
  view.draw(frame, preview, 'left', layers, shirt)
  expect(view.appearance.order).toBe('backHair → baseBody → face → frontHair')
  resolve.mockImplementation(textureAt)
  view.draw(frame, { ...preview, idle: { ...preview.idle, frame: 1 } }, 'left', layers, shirt)
  expect(view.appearance.order).toBe(
    'backHair → farArm → farSleeve → farLeg → nearLeg → torso → upperClothing → nearArm → nearSleeve → head → face → frontHair'
  )
  expect(resolve).toHaveBeenCalledWith('beginner-modular-far-arm', 'idle', 1)
  const paperDollLayers = view.root.children[2].children[0]
  const group = paperDollLayers.children.find((layer) => layer.isCachedAsTexture)
  const children = [...group.children]
  expect(group.children.at(-1).position).toMatchObject({ x: 114 - 192, y: 63 - 320 })
  view.draw({ ...frame, state: 'attack' }, preview, 'right', layers, shirt)
  expect(view.appearance).toMatchObject({ renderState: 'attack', pose: 'neutral', frameIndex: 0, facing: 'right' })
  expect(paperDollLayers.scale.x).toBe(-0.3125)
  expect(resolve).toHaveBeenCalledWith('beginner-modular-near-sleeve', 'idle', 0)
  expect(group.children).toEqual(children)
  const emptySleeve = { ...shirt, frames: [{ ...shirt.frames[0], nearSleeve: null }] }
  view.draw({ ...frame, state: 'jump' }, preview, 'right', layers, emptySleeve)
  expect(view.appearance.order).toContain('upperClothing → nearArm → head')
  view.root.destroy({ children: true })
  scope.destroy()
})

test('a scope loads each atlas once and resolves only its registered sprites and animations', async () => {
  const resource = { frame: vi.fn(() => Texture.WHITE), destroy: vi.fn() }
  const load = vi.fn(async () => resource)
  const scope = createAtlasScope(sprites, '/game/', load)
  scope.prepare('slime')
  scope.prepare('mushroom')
  scope.prepare('unregistered')
  expect(scope.resolve('slime', 'idle', 0)).toBeUndefined()
  await Promise.resolve()
  expect(load).toHaveBeenCalledExactlyOnceWith(sprites.get('slime').atlas, '/game/', expect.any(globalThis.AbortSignal))
  expect(scope.resolve('slime', 'idle', 0)).toEqual({ texture: Texture.WHITE, width: 32, height: 32 })
  expect(scope.resolve('slime', 'missing', 0)).toBeUndefined()
  expect(scope.resolve('unregistered', 'idle', 0)).toBeUndefined()
  scope.destroy()
  scope.destroy()
  expect(resource.destroy).toHaveBeenCalledTimes(1)
  expect(scope.resolve('slime', 'idle', 0)).toBeUndefined()
})

test('a bitmap returned after transfer is destroyed without becoming visible', async () => {
  let complete
  const load = vi.fn(
    () =>
      new Promise((resolve) => {
        complete = resolve
      })
  )
  const scope = createAtlasScope(sprites, '/', load)
  scope.prepare('slime')
  scope.destroy()
  expect(load.mock.calls[0][2].aborted).toBe(true)
  const resource = { frame: vi.fn(), destroy: vi.fn() }
  complete(resource)
  await Promise.resolve()
  expect(resource.destroy).toHaveBeenCalledTimes(1)
  expect(resource.frame).not.toHaveBeenCalled()
  expect(scope.resolve('slime', 'idle', 0)).toBeUndefined()
})

test('an unavailable atlas leaves the existing Beginner vector fallback visible at the body feet', async () => {
  const load = vi.fn(async () => {
    throw new Error('offline')
  })

  const scope = createAtlasScope(sprites, '/', load)

  const view = createBeginnerView({ width: 24, height: 48 }, scope)

  const preview = {
    ...defaultCharacterPreview,
    mode: 'base-body',
  }

  const frame = {
    state: 'run',
    position: { x: 100, y: 250 },
    facing: 'left',
    visualTick: 8,
  }

  scope.prepare(visualIds.beginnerBaseBody)

  view.draw(frame, preview)

  expect(view.root.children.map(({ visible }) => visible)).toEqual([true, false])

  await Promise.resolve()

  view.draw(frame, preview)

  const [fallback, sprite] = view.root.children

  expect(fallback.visible).toBe(true)
  expect(sprite.visible).toBe(false)

  expect({
    x: fallback.x,
    y: fallback.y,
    facing: fallback.scale.x,
  }).toEqual({
    x: 112,
    y: 298,
    facing: -1,
  })

  expect(load).toHaveBeenCalledTimes(1)

  expect(frame.position).toEqual({
    x: 100,
    y: 250,
  })

  view.root.destroy({
    children: true,
    context: true,
  })

  scope.destroy()
})

test.each([
  [visualIds.beginnerStatic, 64, false],
  [visualIds.beginnerBaseBody, 80, true],
])('%s declares a single frame at height %i with production availability %s', (id, height, inProduction) => {
  const { catalog, files } = loadProjectAssets(false, true)

  const { atlas, sprite } = indexSprites(catalog).get(id)

  expect(atlas.height).toBe(256)
  expect(sprite.renderHeight).toBe(height)

  expect(sprite.clips).toMatchObject({
    idle: {
      frames: [
        {
          x: 0,
          y: 0,
          width: atlas.width,
          height: atlas.height,
        },
      ],
    },
  })

  expect(Object.keys(sprite.clips)).toEqual(['idle'])

  expect(files.has(atlas.output)).toBe(true)

  expect(sprites.has(id)).toBe(inProduction)

  expect(loadProjectAssets().files.has(atlas.output)).toBe(inProduction)
})

test.each([
  ['base-body', visualIds.beginnerBaseBody],
  ['character-master', visualIds.beginnerStatic],
])('local and peer views share the %s frame, preserve its proportions and mirror around the body feet', async (mode, id) => {
  const catalog = indexSprites(loadProjectAssets(false, true).catalog)
  const { atlas } = catalog.get(id)
  const texture = new Texture({ source: new TextureSource({ width: atlas.width, height: atlas.height }) })
  const load = vi.fn(async () => ({ frame: () => texture, destroy: () => texture.destroy(true) }))
  const experiment = createAtlasScope(catalog, '/', load, 'linear')
  const body = { width: 24, height: 48 }
  const local = createBeginnerView(body, experiment)
  const peer = createBeginnerView(body, experiment)
  const frame = { state: 'idle', position: { x: 100, y: 250 }, facing: 'right', visualTick: 0 }
  const preview = { ...defaultCharacterPreview, mode, showCollision: true, showFootAnchor: true }

  try {
    experiment.prepare(id)
    await Promise.resolve()
    for (const state of beginnerStates) {
      for (const height of characterPreviewHeights) {
        local.draw({ ...frame, state }, { ...preview, height })
        peer.draw({ ...frame, state, facing: 'left' }, { ...preview, height })
        const [fallback, sprite, collision, foot] = local.root.children
        expect(fallback.visible).toBe(false)
        expect(sprite.texture).toBe(texture)
        expect(sprite.anchor).toMatchObject({ x: 0.5, y: 1 })
        expect(sprite.scale.x).toBe(-height / atlas.height)
        expect(sprite.width).toBeCloseTo((height * atlas.width) / atlas.height)
        expect(sprite.height).toBeCloseTo(height)
        for (const view of [sprite, collision, foot]) expect(view.position).toMatchObject({ x: 112, y: 298 })
        expect(peer.root.children[1].texture).toBe(texture)
        expect(peer.root.children[1].scale.x).toBe(height / atlas.height)
      }
    }
    local.draw(frame, preview, 'left')
    expect(local.root.children[1].scale.x).toBe(preview.height / atlas.height)
    expect(load).toHaveBeenCalledTimes(1)
  } finally {
    for (const { root } of [local, peer]) root.destroy({ children: true, context: true })
    experiment.destroy()
  }
  expect(texture.destroyed).toBe(true)
})

test('the Idle sheet prewarms shared frames and local and peer playback keep separate phases', async () => {
  const { catalog, files } = loadProjectAssets(false, true)
  const experimentSprites = indexSprites(catalog)
  const { atlas, sprite: definition } = experimentSprites.get(visualIds.beginnerIdle)
  const { idlePose, clips } = definition
  expect({ width: atlas.width, height: atlas.height, frames: clips.idle.frames.length }).toEqual({ width: 1536, height: 384, frames: 4 })
  expect(files.has(atlas.output)).toBe(true)
  expect(sprites.has(visualIds.beginnerIdle)).toBe(true)
  expect(loadProjectAssets().files.has(atlas.output)).toBe(true)
  const { head, foot } = idlePose.frames[0].attachments
  expect(idlePose.frames.map(({ attachments }) => attachments.head.y - head.y)).toEqual([0, -1, -3, -1])
  expect(idlePose.frames.map(({ attachments }) => attachments.foot)).toEqual([foot, foot, foot, foot])
  const source = new TextureSource({ width: atlas.width, height: atlas.height })
  const textures = new Map()
  const makeTexture = vi.fn(({ x, y, width, height }) => new Texture({ source, frame: new Rectangle(x, y, width, height) }))
  const cleanup = vi.fn(() => {
    for (const texture of textures.values()) texture.destroy()
    source.destroy()
  })
  const load = vi.fn(async ({ id }) => ({
    frame(rect) {
      if (id !== atlas.id) return id === 'beginner-base-body-atlas' ? Texture.EMPTY : Texture.WHITE
      if (!textures.has(rect)) textures.set(rect, makeTexture(rect))
      return textures.get(rect)
    },
    destroy: id === atlas.id ? cleanup : () => {},
  }))
  const experiment = createAtlasScope(experimentSprites, '/', load)
  experiment.prepare(visualIds.beginnerIdle)
  experiment.prepare(visualIds.beginnerBaseBody)
  const local = createBeginnerView({ width: 24, height: 48 }, experiment, idlePose)
  const peer = createBeginnerView({ width: 24, height: 48 }, experiment, idlePose)
  const sprite = local.root.children[1]
  const remote = peer.root.children[1]
  const preview = { ...defaultCharacterPreview, mode: 'animated-base-body' }
  const frame = { state: 'idle', position: { x: 100, y: 250 }, facing: 'left', visualTick: 0 }
  try {
    await Promise.resolve()
    expect(makeTexture).toHaveBeenCalledTimes(4)
    const [first, inhale, peak, exhale] = [...textures.values()]
    for (const [tick, expected] of [
      [0, first],
      [11.999, first],
      [12, inhale],
      [24, peak],
      [36, exhale],
      [48, first],
    ]) {
      local.draw({ ...frame, visualTick: tick }, preview)
      expect(sprite.texture).toBe(expected)
      expect(sprite.position).toMatchObject({ x: 112, y: 298 })
      expect(sprite.anchor).toMatchObject({ x: 0.5, y: (320 - 8) / 368 })
      expect(sprite.scale).toMatchObject({ x: 0.3125, y: 0.3125 })
    }
    expect((clips.idle.frames.length * clips.idle.ticksPerFrame * 1000) / 30).toBe(800)
    expect(defaultCharacterPreview.idle.speed).toBe(0.5)
    expect(800 / defaultCharacterPreview.idle.speed).toBe(1600)
    peer.draw({ ...frame, visualTick: 59, facing: 'right' }, preview)
    local.draw({ ...frame, visualTick: 60 }, preview)
    expect(sprite.texture).toBe(inhale)
    expect(remote.texture).toBe(first)
    expect(remote.scale.x).toBe(-0.3125)
    peer.draw({ ...frame, visualTick: 71 }, preview)
    expect(remote.texture).toBe(inhale)

    const paused = { ...preview, idle: { ...preview.idle, playing: false } }
    local.draw({ ...frame, visualTick: 72 }, paused)
    expect(sprite.texture).toBe(inhale)
    const manual = { ...paused, idle: { ...paused.idle, frame: 2, showAttachments: true } }
    local.draw({ ...frame, visualTick: 73 }, manual, 'right')
    expect(sprite.texture).toBe(peak)
    const overlay = local.root.children.at(-1)
    expect(overlay.visible).toBe(true)
    expect(overlay.position).toMatchObject({ x: 112, y: 298 })
    expect(overlay.scale).toMatchObject({ x: -0.3125, y: 0.3125 })
    local.draw({ ...frame, visualTick: 76 }, { ...preview, idle: { ...preview.idle, speed: 2 } })
    expect(sprite.texture).toBe(exhale)
    for (const state of ['run', 'jump', 'fall', 'attack', 'hurt', 'death']) {
      local.draw({ ...frame, state, visualTick: 77 }, manual)
      expect(sprite.texture).toBe(Texture.EMPTY)
      expect(sprite.anchor.y).toBe(1)
      expect(overlay.visible).toBe(false)
    }
    local.draw({ ...frame, visualTick: 88 }, preview)
    expect(sprite.texture).toBe(first)
    const standard = { ...preview, idle: { ...preview.idle, speed: 1 } }
    local.draw({ ...frame, visualTick: 94 }, standard)
    expect(sprite.texture).toBe(inhale)
    expect(local.root.children[1]).toBe(sprite)
    expect(makeTexture).toHaveBeenCalledTimes(4)
    expect(load.mock.calls.filter(([entry]) => entry.id === atlas.id)).toHaveLength(1)
  } finally {
    for (const { root } of [local, peer]) root.destroy({ children: true, context: true })
    experiment.destroy()
  }
  expect(cleanup).toHaveBeenCalledOnce()
  expect([...textures.values()].every((texture) => texture.destroyed)).toBe(true)
  expect(source.destroyed).toBe(true)
})

test('Paper Doll composes a single phase with shared textures, per-frame order, and foot-root mirroring', async () => {
  const { catalog, files } = loadProjectAssets(false, true)
  const development = indexSprites(catalog)
  const { atlas: diagnostics } = development.get(diagnosticSpriteId)
  const { idlePose } = development.get(visualIds.beginnerIdle).sprite
  expect(files.has(diagnostics.output)).toBe(true)
  expect(loadProjectAssets().files.has(diagnostics.output)).toBe(false)
  expect(diagnostics.sprites.every(({ id }) => !sprites.has(id))).toBe(true)
  const cleanup = vi.fn()
  const textures = new Map()
  const load = vi.fn(async (atlas) => ({
    frame(rect) {
      if (!textures.has(rect)) textures.set(rect, new Texture({ source: new TextureSource({ width: rect.width, height: rect.height }) }))
      return textures.get(rect)
    },
    destroy: () => cleanup(atlas.id),
  }))
  const assets = createAtlasScope(development, '/', load)
  const local = createBeginnerView({ width: 24, height: 48 }, assets, idlePose)
  const peer = createBeginnerView({ width: 24, height: 48 }, assets, idlePose)
  for (const id of [visualIds.beginnerIdle, visualIds.beginnerBaseBody, diagnosticSpriteId]) assets.prepare(id, true)
  await Promise.resolve()
  const textureFor = (id, index = 0) => textures.get(development.get(id).sprite.clips.idle.frames[index])
  const frame = { state: 'idle', position: { x: 100, y: 250 }, facing: 'left', visualTick: 0 }
  const preview = { ...defaultCharacterPreview, mode: 'paper-doll', showDiagnosticLayers: true }
  const draw = (view, tick, options = preview, facing = 'left') => view.draw({ ...frame, visualTick: tick }, options, facing)
  draw(local, 0)
  draw(peer, 12, preview, 'right')
  const localDoll = local.root.children[2]
  const peerDoll = peer.root.children[2]
  const [stack] = localDoll.children
  const [back, body, face, front] = stack.children
  const expectedLayers = [diagnosticSpriteId, visualIds.beginnerIdle, 'beginner-diagnostic-face', 'beginner-diagnostic-front']
  expect(stack.children.map(({ texture }) => texture)).toEqual(expectedLayers.map((id) => textureFor(id)))
  expect(peerDoll.children[0].children.map(({ texture }) => texture)).toEqual(stack.children.map(({ texture }) => texture))
  expect(localDoll.position).toMatchObject({ x: 112, y: 298 })
  expect(peerDoll.position).toMatchObject({ x: 112, y: 298 })
  expect(stack.scale).toMatchObject({ x: 0.3125, y: 0.3125 })
  expect(peerDoll.children[0].scale).toMatchObject({ x: -0.3125, y: 0.3125 })
  const leftMark = front.toGlobal({ x: 0, y: 0 })
  const rightMark = peerDoll.children[0].children[3].toGlobal({ x: 0, y: 0 })
  expect(leftMark.x + rightMark.x).toBeCloseTo(224, 8)
  expect(leftMark.y).toBeCloseTo(rightMark.y, 8)
  expect(body.position).toMatchObject({ x: -184, y: -312 })
  expect(face.pivot).toMatchObject({ x: 15, y: 9 })
  const sort = vi.spyOn(stack, 'setChildIndex')
  draw(local, 12)
  expect(sort).not.toHaveBeenCalled()
  expect(body.texture).toBe(textureFor(visualIds.beginnerIdle, 1))
  expect(peerDoll.children[0].children[1].texture).toBe(textureFor(visualIds.beginnerIdle))
  const manual = { ...preview, idle: { ...preview.idle, frame: 2, playing: false, showAttachments: true } }
  draw(local, 13, manual, 'right')
  const { head, face: faceAnchor } = idlePose.frames[2].attachments
  expect(back.position).toMatchObject({ x: head.x - 192, y: head.y - 320 })
  expect(front.position).toMatchObject({ x: back.x, y: back.y })
  expect(face.position).toMatchObject({ x: faceAnchor.x - 192, y: faceAnchor.y - 320 })
  expect(stack.children).toEqual([back, body, front, face])
  expect(local.layerOrder).toBe('F2 · backHair → baseBody → frontHair → face')
  expect(body.texture).toBe(textureFor(visualIds.beginnerIdle, 2))
  draw(local, 80, { ...manual, idle: { ...manual.idle, frame: null } })
  expect(body.texture).toBe(textureFor(visualIds.beginnerIdle, 2))
  draw(local, 83, { ...preview, idle: { ...preview.idle, speed: 2 } })
  expect(body.texture).toBe(textureFor(visualIds.beginnerIdle, 3))
  expect(front.visible).toBe(false)
  expect([back, face].every(({ visible }) => visible)).toBe(true)
  draw(local, 95)
  expect(stack.children).toEqual([back, body, face, front])
  expect(front.visible).toBe(true)
  draw(local, 95, { ...preview, showDiagnosticLayers: false })
  expect(local.layerOrder).toBe('F0 · baseBody')
  expect(stack.children.filter(({ visible }) => visible)).toEqual([body])
  local.root.destroy({ children: true, context: true })
  draw(peer, 96)
  expect(peerDoll.children[0].children[1].texture.destroyed).toBe(false)
  expect(cleanup).not.toHaveBeenCalled()
  expect(load.mock.calls.filter(([atlas]) => atlas.id === diagnostics.id)).toHaveLength(1)
  peer.root.destroy({ children: true, context: true })
  assets.destroy()
  expect(cleanup.mock.calls.filter(([id]) => id === diagnostics.id)).toHaveLength(1)
  for (const texture of textures.values()) texture.destroy(true)
})

test('pose-specific parts reuse the shared frame index and a missing split part hides its partner', async () => {
  const { catalog } = loadProjectAssets(false, true)
  const development = indexSprites(catalog)
  const { idlePose } = development.get(visualIds.beginnerIdle).sprite
  const scope = createAtlasScope(development, '/', async () => ({ frame: () => Texture.WHITE, destroy() {} }))
  scope.prepare(diagnosticSpriteId, true)
  await Promise.resolve()
  const resolve = vi.spyOn(scope, 'textureAt')
  const view = createPaperDollView(scope, idlePose.pivotPx)
  const parts = { face: { kind: 'pose', spriteId: diagnosticSpriteId, offsetPx: { x: 10, y: 20 } } }
  const weapon = { kind: 'attached', spriteId: diagnosticSpriteId, attachment: 'mainHand', originPx: { x: 1, y: 2 } }
  const order = ['baseBody', 'face', 'weaponBack', 'weaponFront', 'bodyForeground']
  view.draw(idlePose.frames[0], 'idle', 0, Texture.WHITE, order, { ...parts, weaponBack: weapon, bodyForeground: parts.face }, 0, 0, 1, 1)
  const [, face] = view.root.children[0].children
  expect(face.position).toMatchObject({ x: -182, y: -300 })
  expect(view.order).toBe('baseBody → face')
  view.draw(idlePose.frames[1], 'idle', 1, Texture.WHITE, order, { ...parts, weaponBack: weapon, weaponFront: null }, 0, 0, 1, 1)
  expect(resolve).toHaveBeenCalledWith(diagnosticSpriteId, 'idle', 1)
  expect(view.order).toBe('baseBody → weaponBack')
  expect(view.root.children[0].children[1].angle).toBeCloseTo(idlePose.frames[1].attachments.mainHand.rotationDeg)
  view.root.destroy({ children: true })
  scope.destroy()
})

test('Paper Doll falls back to the current static body and vector graphics when its textures are unavailable', async () => {
  const development = indexSprites(loadProjectAssets(false, true).catalog)

  const { idlePose } = development.get(visualIds.beginnerIdle).sprite

  const preview = {
    ...defaultCharacterPreview,
    mode: 'paper-doll',
    modularBody: false,
    idle: {
      ...defaultCharacterPreview.idle,
      showAttachments: true,
    },
  }

  const frame = {
    state: 'idle',
    position: { x: 100, y: 250 },
    facing: 'left',
    visualTick: 0,
  }

  for (const hasStaticBody of [true, false]) {
    const load = vi.fn(async ({ id }) => {
      if (id === 'beginner-base-body-idle-atlas' || (id === 'beginner-base-body-atlas' && !hasStaticBody)) {
        throw new Error('offline')
      }

      return {
        frame: () => Texture.EMPTY,
        destroy() {},
      }
    })

    const assets = createAtlasScope(development, '/', load)

    const view = createBeginnerView({ width: 24, height: 48 }, assets, idlePose)

    for (const id of [visualIds.beginnerIdle, visualIds.beginnerBaseBody, diagnosticSpriteId]) {
      assets.prepare(id)
    }

    await Promise.resolve()

    view.draw(frame, preview)

    expect(view.layerOrder).toBeUndefined()
    expect(view.root.children).toHaveLength(2)

    const [fallback, sprite] = view.root.children

    expect(fallback.visible).toBe(!hasStaticBody)
    expect(sprite.visible).toBe(hasStaticBody)

    if (hasStaticBody) {
      expect(sprite.texture).toBe(Texture.EMPTY)
    } else {
      expect(fallback.position).toMatchObject({
        x: 112,
        y: 298,
      })
    }

    expect(load.mock.calls.some(([atlas]) => atlas.id === 'beginner-base-body-idle-atlas')).toBe(true)

    expect(load.mock.calls.some(([atlas]) => atlas.id === 'beginner-base-body-atlas')).toBe(true)

    view.root.destroy({
      children: true,
      context: true,
    })

    assets.destroy()
  }
})

test('Hair 01 and Face 01 follow each Idle anchor and mirror the calibrated local transform around the feet', async () => {
  const { catalog } = loadProjectAssets(false, true)
  const appearances = createAppearanceCatalog(catalog)
  const parts = appearances.select(defaultAppearance)
  const neutralLayers = resolveAppearanceLayers(parts, {
    hidden: new Set(),
    calibrations: new Map(Object.values(parts).map(({ spriteId }) => [spriteId, { xPx: 0, yPx: 0, scale: 1 }])),
  })
  const face01SpriteId = parts.face.spriteId
  const backHair01SpriteId = parts.backHair.spriteId
  const frontHair01SpriteId = parts.frontHair.spriteId
  const development = indexSprites(catalog)
  const { idlePose } = development.get(visualIds.beginnerIdle).sprite
  const { atlas, sprite: definition } = development.get(face01SpriteId)
  const { offsetPx, defaultCalibration: faceCalibration } = definition.attachedAppearance
  const hair = development.get(backHair01SpriteId)
  const front = development.get(frontHair01SpriteId)
  const frontHairCalibration = { xPx: 4.5, yPx: -2.5, scale: 1.12 }
  const frontTexture = new Texture({ source: new TextureSource({ width: front.atlas.width, height: front.atlas.height }) })
  const freeFront = vi.fn(() => frontTexture.destroy(true))
  const backHairCalibration = { xPx: -8.5, yPx: 12.5, scale: 0.85 }
  const hairTexture = new Texture({ source: new TextureSource({ width: hair.atlas.width, height: hair.atlas.height }) })
  const freeHair = vi.fn(() => hairTexture.destroy(true))
  const source = new TextureSource({ width: atlas.width, height: atlas.height })
  const faceTexture = new Texture({ source })
  const staticTexture = new Texture({ source: new TextureSource({ width: 180, height: 256 }) })
  const freeFace = vi.fn(() => faceTexture.destroy(true))
  let finishFrontLoad
  const load = vi.fn(async ({ id }) => {
    if (id === front.atlas.id) {
      await new Promise((resolve) => {
        finishFrontLoad = resolve
      })
      return { frame: () => frontTexture, destroy: freeFront }
    }
    if (id === hair.atlas.id) return { frame: () => hairTexture, destroy: freeHair }
    if (id === atlas.id) return { frame: () => faceTexture, destroy: freeFace }
    if (id === 'beginner-base-body-atlas') return { frame: () => staticTexture, destroy: () => staticTexture.destroy(true) }
    return { frame: () => Texture.WHITE, destroy() {} }
  })
  const assets = createAtlasScope(development, '/', load)
  const local = createBeginnerView({ width: 24, height: 48 }, assets, idlePose)
  const peer = createBeginnerView({ width: 24, height: 48 }, assets, idlePose)
  assets.prepare(visualIds.beginnerIdle)
  assets.prepare(face01SpriteId, true)
  assets.prepare(backHair01SpriteId, true)
  await Promise.resolve()
  const frame = { state: 'idle', position: { x: 100, y: 250 }, facing: 'left', visualTick: 0 }
  const preview = { ...defaultCharacterPreview, mode: 'paper-doll' }
  local.draw(frame, preview, 'left', neutralLayers)
  peer.draw(frame, preview, 'right', neutralLayers)
  expect(local.layerOrder).toBe('F0 · baseBody → face')
  finishFrontLoad()
  await vi.waitFor(() => expect(assets.textureAt(frontHair01SpriteId, 'idle', 0)).toBe(frontTexture))
  local.draw(frame, preview, 'left', neutralLayers)
  peer.draw(frame, preview, 'right', neutralLayers)
  const [backHair, body, face, frontHair] = local.root.children[2].children[0].children
  const [remoteHair, , remoteFace, remoteFront] = peer.root.children[2].children[0].children
  expect(frontHair.texture).toBe(frontTexture)
  expect(remoteFront.texture).toBe(frontTexture)
  expect(backHair.texture).toBe(hairTexture)
  expect(remoteHair.texture).toBe(hairTexture)
  const hairCorner = backHair.toGlobal({ x: 0, y: 0 })
  const feet = { x: 112, y: 298 }
  const scale = 80 / 256
  expect(body.position).toMatchObject({ x: -184, y: -312 })
  expect(face.texture).toBe(faceTexture)
  expect(remoteFace.texture).toBe(faceTexture)
  expect(hairCorner.x).toBeCloseTo(feet.x + (hair.sprite.attachedAppearance.offsetPx.x - 192) * scale, 8)
  expect(hairCorner.y).toBeCloseTo(feet.y + (hair.sprite.attachedAppearance.offsetPx.y - 320) * scale, 8)
  const neutral = face.toGlobal({ x: 0, y: 0 })
  expect(neutral.x).toBeCloseTo(feet.x + (offsetPx.x - 192) * scale, 8)
  expect(neutral.y).toBeCloseTo(feet.y + (offsetPx.y - 320) * scale, 8)
  const overrides = {
    hidden: new Set(),
    calibrations: new Map([
      [backHair01SpriteId, backHairCalibration],
      [frontHair01SpriteId, frontHairCalibration],
    ]),
  }
  const calibrated = resolveAppearanceLayers(parts, overrides)
  const hide = (spriteId) => resolveAppearanceLayers(parts, { ...overrides, hidden: new Set([spriteId]) })
  for (const [index, { attachments }] of idlePose.frames.entries()) {
    const paused = {
      ...preview,
      idle: { ...preview.idle, playing: false, frame: index },
    }
    local.draw(frame, paused, 'left', calibrated)
    expect(local.layerOrder).toBe(`F${index} · backHair → baseBody → face → frontHair`)
    expect(face.position.x).toBeCloseTo(attachments.face.x - 192 + faceCalibration.xPx, 8)
    expect(face.position.y).toBeCloseTo(attachments.face.y - 320 + faceCalibration.yPx, 8)
    expect(face.scale).toMatchObject({ x: faceCalibration.scale, y: faceCalibration.scale })
    expect(backHair.position.x).toBeCloseTo(attachments.head.x - 192 + backHairCalibration.xPx, 8)
    expect(backHair.position.y).toBeCloseTo(attachments.head.y - 320 + backHairCalibration.yPx, 8)
    expect(backHair.scale).toMatchObject({ x: backHairCalibration.scale, y: backHairCalibration.scale })
    expect(frontHair.position.x).toBeCloseTo(attachments.head.x - 192 + frontHairCalibration.xPx, 8)
    expect(frontHair.position.y).toBeCloseTo(attachments.head.y - 320 + frontHairCalibration.yPx, 8)
    expect(frontHair.scale).toMatchObject({ x: frontHairCalibration.scale, y: frontHairCalibration.scale })
    const frontLeft = frontHair.toGlobal({ x: 0, y: 0 })
    const hairLeft = backHair.toGlobal({ x: 0, y: 0 })
    const left = face.toGlobal({ x: 0, y: 0 })
    local.draw(frame, paused, 'right', calibrated)
    const right = face.toGlobal({ x: 0, y: 0 })
    const frontRight = frontHair.toGlobal({ x: 0, y: 0 })
    expect(frontLeft.x + frontRight.x).toBeCloseTo(2 * feet.x, 8)
    expect(frontLeft.y).toBeCloseTo(frontRight.y, 8)
    const hairRight = backHair.toGlobal({ x: 0, y: 0 })
    expect(hairLeft.x + hairRight.x).toBeCloseTo(2 * feet.x, 8)
    expect(hairLeft.y).toBeCloseTo(hairRight.y, 8)
    expect(left.x + right.x).toBeCloseTo(2 * feet.x, 8)
    expect(left.y).toBeCloseTo(right.y, 8)
    expect(body.position).toMatchObject({ x: -184, y: -312 })
    expect(body.scale).toMatchObject({ x: 1, y: 1 })
  }
  local.draw(frame, preview, 'left', hide(face01SpriteId))
  expect(face.visible).toBe(false)
  expect(backHair.visible).toBe(true)
  local.draw(frame, preview, 'left', hide(backHair01SpriteId))
  expect(face.visible).toBe(true)
  expect(backHair.visible).toBe(false)
  expect(frontHair.visible).toBe(true)
  local.draw(frame, preview, 'left', hide(frontHair01SpriteId))
  expect(local.layerOrder).toBe('F3 · backHair → baseBody → face')
  expect(frontHair.visible).toBe(false)
  local.draw(frame, preview, 'left', neutralLayers)
  expect(local.root.children[2].children[0].children).toEqual([backHair, body, face, frontHair])
  expect(face.visible).toBe(true)
  expect(face.texture).toBe(faceTexture)
  expect(face.scale.x).toBe(1)
  const doll = local.root.children[2]
  const stack = doll.children[0]
  const { face: neutralAnchor } = idlePose.frames[0].attachments
  local.draw({ ...frame, state: 'run', visualTick: 149 }, preview, 'left', calibrated)
  expect(local.layerOrder).toBe('Neutral · backHair → baseBody → face → frontHair')
  expect(body.texture).toBe(Texture.WHITE)
  expect(body.position).toMatchObject({ x: -184, y: -312 })
  expect(backHair.toGlobal(backHair.pivot).x).toBeCloseTo(
    feet.x + (idlePose.frames[0].attachments.head.x - 192 + backHairCalibration.xPx) * scale,
    8
  )
  assets.prepare(visualIds.beginnerBaseBody)
  await Promise.resolve()
  const noHair = resolveAppearanceLayers(appearances.select({ hairId: null, faceId: defaultAppearance.faceId }))
  const noFace = resolveAppearanceLayers(appearances.select({ hairId: defaultAppearance.hairId, faceId: 'unknown-face' }))
  const noAppearance = resolveAppearanceLayers(appearances.select({ hairId: '__proto__', faceId: null }))
  expect(noAppearance).toEqual({})
  for (const state of beginnerStates.filter((state) => state !== 'idle')) {
    local.draw({ ...frame, state, visualTick: 150 }, preview, 'left', calibrated)
    const left = face.toGlobal({ x: 0, y: 0 })
    local.draw({ ...frame, state, visualTick: 151 }, preview, 'left', noHair)
    expect(local.appearance).toMatchObject({ renderState: state, frameIndex: 0, facing: 'left', order: 'baseBody → face' })
    local.draw({ ...frame, state, visualTick: 152 }, preview, 'right', noFace)
    expect(local.appearance).toMatchObject({ renderState: state, frameIndex: 0, facing: 'right', order: 'backHair → baseBody → frontHair' })
    expect(doll.position).toMatchObject(feet)
    expect(peer.layerOrder).toBe('F0 · backHair → baseBody → face → frontHair')
    local.draw({ ...frame, state, visualTick: 183 }, preview, 'right', calibrated)
    const right = face.toGlobal({ x: 0, y: 0 })
    expect(local.layerOrder).toBe('Neutral · backHair → baseBody → face → frontHair')
    expect(local.root.children[2]).toBe(doll)
    expect(stack.children).toEqual([backHair, body, face, frontHair])
    expect(frontHair.visible).toBe(true)
    expect(frontHair.texture).toBe(frontTexture)
    expect(frontHair.position.x).toBeCloseTo(idlePose.frames[0].attachments.head.x - 192 + frontHairCalibration.xPx, 8)
    expect(frontHair.position.y).toBeCloseTo(idlePose.frames[0].attachments.head.y - 320 + frontHairCalibration.yPx, 8)
    expect(backHair.visible).toBe(true)
    expect(backHair.texture).toBe(hairTexture)
    expect(backHair.position.x).toBeCloseTo(idlePose.frames[0].attachments.head.x - 192 + backHairCalibration.xPx, 8)
    expect(backHair.position.y).toBeCloseTo(idlePose.frames[0].attachments.head.y - 320 + backHairCalibration.yPx, 8)
    expect(body.texture).toBe(staticTexture)
    expect(body.position).toMatchObject({ x: -90, y: -256 })
    expect(face.texture).toBe(faceTexture)
    expect(face.position.x).toBeCloseTo(neutralAnchor.x - 192 + faceCalibration.xPx, 8)
    expect(face.position.y).toBeCloseTo(neutralAnchor.y - 320 + faceCalibration.yPx, 8)
    expect(left.x + right.x).toBeCloseTo(2 * feet.x, 8)
    expect(left.y).toBeCloseTo(right.y, 8)
  }
  local.draw({ ...frame, state: 'run', visualTick: 184 }, preview, 'left', hide(face01SpriteId))
  expect(local.layerOrder).toBe('Neutral · backHair → baseBody → frontHair')
  local.draw({ ...frame, visualTick: 185 }, preview, 'left', calibrated)
  expect(local.layerOrder).toBe('F0 · backHair → baseBody → face → frontHair')
  expect(body.texture).toBe(Texture.WHITE)
  expect(stack.children).toEqual([backHair, body, face, frontHair])
  local.root.destroy({ children: true, context: true })
  expect(remoteFace.texture.destroyed).toBe(false)
  expect(remoteHair.texture.destroyed).toBe(false)
  expect(remoteFront.texture.destroyed).toBe(false)
  expect(load.mock.calls.filter(([entry]) => entry.id === front.atlas.id)).toHaveLength(1)
  expect(load.mock.calls.filter(([entry]) => entry.id === hair.atlas.id)).toHaveLength(1)
  expect(load.mock.calls.filter(([entry]) => entry.id === atlas.id)).toHaveLength(1)
  peer.root.destroy({ children: true, context: true })
  assets.destroy()
  expect(freeFace).toHaveBeenCalledOnce()
  expect(freeHair).toHaveBeenCalledOnce()
  expect(freeFront).toHaveBeenCalledOnce()
  expect(frontTexture.destroyed).toBe(true)
  expect(hairTexture.destroyed).toBe(true)
  expect(faceTexture.destroyed).toBe(true)
  expect(source.destroyed).toBe(true)
})
