import { loadGrayboxGameData, serializeMapManifest } from '@viesma/game-data'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { indexSprites, visualIds } from '../src/rendering/assets/catalog.ts'
import { createAppearanceCatalog, defaultAppearance, resolveAppearanceLayers } from '../src/rendering/assets/character-appearance.ts'
import { attributionPath, buildAssetCatalog, validateTiledAssetReferences } from '../tools/asset-manifest.ts'
import { assetRoot, loadProjectAssets } from '../tools/asset-project.ts'
import { viesmaAssets } from '../tools/vite-assets.ts'

let root
let input
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'viesma-assets-'))
  cpSync(assetRoot, root, { recursive: true })
  input = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('registered assets', () => {
  test('validates Staff Cast timing, a shared staff and an explicit slot without per-frame scale', () => {
    const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'))
    const character = read('experimental-character.json')
    const staffManifest = read('experimental-staff-cast-01.json')
    const [weaponAtlas, poseAtlas] = staffManifest.atlases
    const { staffCastPose } = poseAtlas
    const weapon = weaponAtlas.sprites[0].weaponAppearance
    const validate = () => buildAssetCatalog(input, root, true, character, staffManifest).catalog
    const preview = validate()
    const { staffCast } = preview
    expect(staffCast.durationsTicks).toEqual([10, 10, 10])
    expect(staffCast.frames.map(({ modular }) => modular.boundsPx)).toEqual(Array(3).fill(staffCast.frames[0].modular.boundsPx))
    const appearances = createAppearanceCatalog(preview)
    expect(appearances.selectStaff(weapon.appearanceId)).toMatchObject({
      lengthWorldUnits: 100,
      nativeAxisDeg: 0,
      staff: weapon.staff,
    })
    expect(appearances.selectWeapon(weapon.appearanceId)).toBeUndefined()
    const production = loadProjectAssets().catalog
    expect(production.staffCast).toEqual(staffCast)
    expect(indexSprites(production).get(weapon.appearanceId)).toEqual(indexSprites(preview).get(weapon.appearanceId))
    staffCastPose.frames[0].scale = 0.5
    expect(validate).toThrow(/one hand transform/)
    delete staffCastPose.frames[0].scale
    staffCastPose.frames[0].slot = 'weaponFront'
    expect(validate).toThrow(/one hand transform/)
    staffCastPose.frames[0].slot = 'weaponBack'
    weapon.staff.nativeAxis = '-X'
    expect(validate).toThrow(/\+X staff geometry/)
    weapon.staff.nativeAxis = '+X'
    const castOrigin = weapon.staff.castOriginPx
    weapon.staff.castOriginPx = { x: 321, y: 20 }
    expect(validate).toThrow(/trimmed weapon frame/)
    weapon.staff.castOriginPx = castOrigin
    staffCastPose.weaponAppearanceId = 'unknown-staff'
    expect(validate).toThrow(/registered staff weapon/)
  })

  test('validates Slash 02 comparison sprites, attachments and draw order as development-only frames', () => {
    const attack = JSON.parse(readFileSync(join(root, 'experimental-beginner-attack.json'), 'utf8'))
    const atlas = attack.atlases[0]
    const [windup, strike] = atlas.attackPose.frames
    const validate = () => buildAssetCatalog(input, root, true, attack)
    const { catalog, files } = validate()
    expect(catalog.beginnerAttack[0]).toMatchObject({
      index: 0,
      durationTicks: 4,
      baseSpriteId: windup.layers.baseBody.spriteId,
      sourceSpriteId: windup.layers.sourceBody.spriteId,
      full: { attachments: windup.attachments },
      modular: { drawOrder: windup.drawOrder },
      weaponCalibration: windup.weaponCalibration,
    })
    expect(catalog.beginnerAttack[1].modular.layers.farArm).toBeNull()
    expect([...files.keys()]).toContain(indexSprites(catalog).get(windup.layers.head.spriteId).atlas.output)
    expect(loadProjectAssets().catalog.beginnerAttack).toBeUndefined()
    expect(() => buildAssetCatalog({ ...input, atlases: [...input.atlases, atlas] }, root)).toThrow(/optional development atlas/)
    windup.attachments.foot.y = 319
    expect(validate).toThrow(/Invalid foot attachments/)
    windup.attachments.foot.y = 320
    const mainHand = windup.attachments.mainHand
    windup.attachments.mainHand = { ...mainHand, rotationDeg: -1 }
    expect(validate).toThrow(/Invalid attachment mainHand/)
    windup.attachments.mainHand = mainHand
    const nearArm = windup.layers.nearArm
    windup.layers.nearArm = windup.layers.farArm
    expect(validate).toThrow(/Expected distinct/)
    windup.layers.nearArm = nearArm
    strike.drawOrder.reverse()
    expect(validate).toThrow(/Unexpected attack frame draw order/)
  })

  test('validates the six Fire Impact rectangles and shares one hashed atlas across builds', () => {
    const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'))
    const character = read('experimental-character.json')
    const staff = read('experimental-staff-cast-01.json')
    const impact = staff.atlases.find(({ id }) => id === 'fire-impact-01-atlas')
    const validate = () => buildAssetCatalog(input, root, false, character, staff)
    const { catalog, files } = validate()
    const { atlas, sprite } = indexSprites(catalog).get('fire-impact-01')
    expect(atlas).toMatchObject({ width: 1536, height: 256 })
    expect(sprite).toMatchObject({
      type: 'effect',
      renderWidth: 100,
      renderHeight: 100,
      clips: {
        impact: {
          loop: false,
          frames: Array.from({ length: 6 }, (_, i) => ({ x: i * 256, y: 0, width: 256, height: 256 })),
        },
      },
    })
    expect(atlas.output).toBe(`game-assets/fire-impact-01-atlas.${impact.sha256.slice(0, 16)}.png`)
    expect(createHash('sha256').update(files.get(atlas.output)).digest('hex')).toBe(impact.sha256)
    const production = loadProjectAssets()
    expect(indexSprites(production.catalog).get('fire-impact-01')).toEqual({ atlas, sprite })
    expect(production.files.get(atlas.output)).toEqual(files.get(atlas.output))
    impact.sprites[0].clips.impact.frames[5].x++
    expect(validate).toThrow()
  })

  test('validates a development weapon with a trimmed grip, independent blade axis and an existing depth pair', () => {
    const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'))
    const character = read('experimental-character.json')
    const modular = read('experimental-modular-character.json')
    const weapon = read('experimental-training-sword-01.json')
    const validate = () => buildAssetCatalog(input, root, true, character, modular, weapon).catalog
    const raw = weapon.atlases[0].sprites[0].weaponAppearance
    const part = createAppearanceCatalog(validate()).selectWeapon(raw.appearanceId)
    expect(part).toMatchObject({
      attachment: 'mainHand',
      defaultSlot: 'weaponBack',
      lengthWorldUnits: 48,
      defaultLengthWorldUnits: 64,
      originPx: raw.originPx,
      bladeTipPx: raw.bladeTipPx,
      defaultCalibration: raw.defaultCalibration,
    })
    expect(part.nativeAxisDeg).toBeCloseTo(-90.1344, 3)
    expect(indexSprites(validate()).get(part.spriteId).sprite.clips.idle.frames[0]).toEqual({ x: 2, y: 2, width: 64, height: 154 })
    const grip = raw.originPx
    raw.originPx = { x: 64, y: 127 }
    expect(validate).toThrow(/trimmed weapon frame/)
    raw.originPx = raw.bladeTipPx
    expect(validate).toThrow(/distinct weapon grip/)
    raw.originPx = grip
    const rotation = raw.defaultCalibration.rotationDeg
    raw.defaultCalibration.rotationDeg = Infinity
    expect(validate).toThrow(/uniform scale and rotation/)
    raw.defaultCalibration.rotationDeg = rotation
    expect(() => buildAssetCatalog(input, root, true, character, weapon)).toThrow(/both weapon slots/)
    expect(() => buildAssetCatalog({ ...input, atlases: [...input.atlases, ...weapon.atlases] }, root, true, character, modular)).toThrow(
      /optional development player atlas/
    )
    expect(createAppearanceCatalog(loadProjectAssets().catalog).weapons.size).toBe(0)
  })

  test('resolves Hoodie 01 from its own development atlas and validates its required three parts', () => {
    const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'))
    const original = read('experimental-character.json')
    const modular = read('experimental-modular-character.json')
    const hoodie = read('experimental-hoodie-01.json')
    const raw = hoodie.atlases[0].sprites[0].poseClothing
    const validate = () => buildAssetCatalog(input, root, true, original, modular, hoodie)
    const outfit = createAppearanceCatalog(validate().catalog).selectClothing('hoodie-01')
    expect(outfit.fitting).toMatchObject({ originPx: { x: 191, y: 229 }, defaultCalibration: { xPx: 0, yPx: 0, scale: 1 } })
    expect(outfit.frames.map((frame) => Object.keys(frame))).toEqual(
      Array.from({ length: 4 }, () => ['upperClothing', 'farSleeve', 'nearSleeve'])
    )
    const layer = raw.clips.idle.frames[2].layers.nearSleeve
    raw.clips.idle.frames[2].layers.nearSleeve = null
    expect(validate).toThrow(/Expected an object/)
    raw.clips.idle.frames[2].layers.nearSleeve = { ...layer, frameIndex: 1 }
    expect(validate).toThrow(/same Idle frame/)
    raw.clips.idle.frames[2].layers.nearSleeve = layer
    raw.defaultCalibration.scale = 2
    expect(validate).toThrow(/whole-garment calibration/)
    expect([...loadProjectAssets().files.keys()].some((file) => file.includes('hoodie'))).toBe(false)
  })

  test('validates six same-frame body parts, ordered draw slots and explicitly empty clothing layers', () => {
    const original = JSON.parse(readFileSync(join(root, 'experimental-character.json'), 'utf8'))
    const modular = JSON.parse(readFileSync(join(root, 'experimental-modular-character.json'), 'utf8'))
    const pose = modular.atlases[0].sprites[0].modularIdlePose
    const frames = pose.clips.idle.frames
    const garment = pose.clothing.clips.idle.frames
    const validate = () => buildAssetCatalog(input, root, true, original, modular).catalog
    garment[1].layers.farSleeve = null
    const order = frames[1].drawOrder
    const nearArm = order.indexOf('nearArm')
    const nearSleeve = order.indexOf('nearSleeve')
    ;[order[nearArm], order[nearSleeve]] = [order[nearSleeve], order[nearArm]]
    const catalog = validate()
    const normalized = indexSprites(catalog).get(visualIds.beginnerModular).sprite.modularIdlePose
    expect(normalized.frames[1].drawOrder).toEqual(order)
    expect(normalized.frames[2].layers.head.offsetPx).toEqual({ x: 114, y: 61 })
    expect(createAppearanceCatalog(catalog).selectClothing('diagnostic-shirt').frames[1]).toMatchObject({
      farSleeve: null,
      nearSleeve: { kind: 'pose', spriteId: 'beginner-modular-near-sleeve' },
    })
    expect(createAppearanceCatalog(catalog).selectClothing('unknown')).toBeUndefined()
    delete garment[1].layers.farSleeve
    expect(validate).toThrow(/explicit null/)
    garment[1].layers.farSleeve = null
    const farArm = frames[2].layers.farArm
    delete frames[2].layers.farArm
    expect(validate).toThrow(/six body parts/)
    frames[2].layers.farArm = { ...farArm, textureFrameIndex: 0 }
    expect(validate).toThrow(/same Idle frame/)
    frames[2].layers.farArm = { ...farArm, spriteId: frames[2].layers.nearArm.spriteId }
    expect(validate).toThrow(/changes sprite/)
    frames[2].layers.farArm = { ...farArm, offsetPx: { x: 383, y: 300 } }
    expect(validate).toThrow(/integer/)
    frames[2].layers.farArm = farArm
    frames[2].index = 1
    expect(validate).toThrow(/six body parts/)
    frames[2].index = 2
    expect(() => buildAssetCatalog({ ...input, atlases: [...input.atlases, ...modular.atlases] }, root, true, original)).toThrow(
      /optional development atlas/
    )
  })

  test('registers the production Paper Doll and world assets', () => {
    const { catalog, files } = loadProjectAssets()
    const sprites = indexSprites(catalog)

    expect(catalog.schemaVersion).toBe(1)
    expect(catalog.atlases).toHaveLength(12)

    const requiredIds = [
      visualIds.beginnerBaseBody,
      visualIds.beginnerIdle,
      visualIds.beginnerModular,
      visualIds.guide,
      visualIds.trailTile,
      visualIds.loot,
      ...Object.values(visualIds.monsters),
      'beginner-face-01',
      'beginner-back-hair-red-01',
      'beginner-front-hair-red-01',
      'thorn-staff-01',
      'staff-flame-01',
      'fire-impact-01',
    ]

    for (const id of requiredIds) {
      expect(sprites.has(id), id).toBe(true)
    }

    expect(sprites.has('beginner')).toBe(false)

    expect(files.get(attributionPath).toString()).toContain('Generator: draw-graybox.mjs')
  })

  test('canonicalizes unordered entries and emits the same names and bytes', () => {
    const first = buildAssetCatalog(input, root)
    input.atlases.reverse()
    for (const atlas of input.atlases) {
      atlas.sprites.reverse()
      for (const sprite of atlas.sprites) sprite.clips = Object.fromEntries(Object.entries(sprite.clips).reverse())
    }
    const second = buildAssetCatalog(input, root)
    expect(JSON.stringify(second.catalog)).toBe(JSON.stringify(first.catalog))
    expect([...second.files]).toEqual([...first.files])
  })

  test('permits only an explicitly optional missing PNG in development', () => {
    const field = input.atlases.find(({ id }) => id === 'field-atlas')
    rmSync(join(root, field.source))
    expect(() => buildAssetCatalog(input, root)).toThrow(expect.objectContaining({ code: 'MISSING_FILE' }))
    const { catalog, files } = buildAssetCatalog(input, root, true)
    expect(files.has(indexSprites(catalog).get('slime').atlas.output)).toBe(false)
    field.optionalInDevelopment = false
    expect(() => buildAssetCatalog(input, root, true)).toThrow(expect.objectContaining({ code: 'MISSING_FILE' }))
  })

  test('preserves valid Paper Doll draw order and rejects duplicate, unknown or missing body slots', () => {
    const development = JSON.parse(readFileSync(join(root, 'experimental-character.json'), 'utf8'))
    const { idlePose } = development.atlases.find(({ id }) => id === 'beginner-base-body-idle-atlas').sprites[0]
    const frame = idlePose.clips.idle.frames[0]
    frame.drawOrder = ['backHair', 'baseBody', 'frontHair', 'face']
    const { catalog } = buildAssetCatalog(input, root, true, development)
    expect(indexSprites(catalog).get(visualIds.beginnerIdle).sprite.idlePose.frames[0].drawOrder).toEqual(frame.drawOrder)
    for (const order of [['baseBody', 'baseBody'], ['baseBody', 'unknown'], ['face']]) {
      frame.drawOrder = order
      expect(() => buildAssetCatalog(input, root, true, development)).toThrow(expect.objectContaining({ code: 'INVALID_MANIFEST' }))
    }
  })

  test('validates the Face 01 anchor and restricts its atlas in production', () => {
    const development = JSON.parse(readFileSync(join(root, 'experimental-character.json'), 'utf8'))
    const atlas = development.atlases.find(({ id }) => id === 'beginner-face-01-atlas')
    const { attachedAppearance } = atlas.sprites[0]
    expect(
      indexSprites(buildAssetCatalog(input, root, true, development).catalog).get('beginner-face-01').sprite.attachedAppearance
        .defaultCalibration
    ).toEqual({ xPx: 5.5, yPx: 27.5, scale: 1.3 })
    attachedAppearance.defaultCalibration.xPx = 5.25
    expect(() => buildAssetCatalog(input, root, true, development)).toThrow(expect.objectContaining({ code: 'INVALID_MANIFEST' }))
    attachedAppearance.defaultCalibration.xPx = 5.5
    expect(loadProjectAssets().catalog.atlases.some(({ id }) => id === atlas.id)).toBe(true)
    expect(() => buildAssetCatalog({ ...input, atlases: [...input.atlases, atlas] }, root)).toThrow(
      expect.objectContaining({ code: 'INVALID_MANIFEST' })
    )
    attachedAppearance.originPx.x++
    expect(() => buildAssetCatalog(input, root, true, development)).toThrow(expect.objectContaining({ code: 'INVALID_REFERENCE' }))
    attachedAppearance.originPx.x = 23.99
    attachedAppearance.poseVersion++
    expect(() => buildAssetCatalog(input, root, true, development)).toThrow(expect.objectContaining({ code: 'INVALID_MANIFEST' }))
    attachedAppearance.poseVersion--
  })

  test.each([
    ['back', 'backHair', { xPx: -37.5, yPx: 6.5, scale: 1.18 }, { x: 143, y: 60 }, { x: 53.2, y: 66.78 }],
    ['front', 'frontHair', { xPx: 1.5, yPx: 0.5, scale: 1.1 }, { x: 89, y: 22 }, { x: 107.2, y: 104.78 }],
  ])('validates the %s hair anchor and restricts its atlas in production', (part, slot, defaultCalibration, offsetPx, originPx) => {
    const development = JSON.parse(readFileSync(join(root, 'experimental-character.json'), 'utf8'))
    const hairAtlas = development.atlases.find(({ id }) => id === 'beginner-' + part + '-hair-red-01-atlas')
    const hair = hairAtlas.sprites[0]
    const validated = indexSprites(buildAssetCatalog(input, root, true, development).catalog).get(hair.id).sprite
    expect(validated.attachedAppearance).toEqual({
      appearanceId: 'red-01',
      label: 'Red 01',
      slot,
      attachment: 'head',
      defaultCalibration,
      offsetPx,
      originPx,
    })
    expect(validated.clips.idle.frames).toHaveLength(1)
    expect(loadProjectAssets().catalog.atlases.some(({ id }) => id === hairAtlas.id)).toBe(true)
    expect(() => buildAssetCatalog({ ...input, atlases: [...input.atlases, hairAtlas] }, root)).toThrow(
      expect.objectContaining({ code: 'INVALID_MANIFEST' })
    )
    hair.attachedAppearance.appearanceId = '../red-01'
    expect(() => buildAssetCatalog(input, root, true, development)).toThrow(expect.objectContaining({ code: 'INVALID_MANIFEST' }))
    hair.attachedAppearance.appearanceId = 'red-01'
    hair.attachedAppearance.originPx.y++
    expect(() => buildAssetCatalog(input, root, true, development)).toThrow(expect.objectContaining({ code: 'INVALID_REFERENCE' }))
  })

  test('registers single-part diagnostic hairstyles and rejects duplicate appearance slots', () => {
    const development = JSON.parse(readFileSync(join(root, 'experimental-character.json'), 'utf8'))
    const atlas = development.atlases.find(({ id }) => id === 'beginner-paper-doll-diagnostics-atlas')
    for (const [part, slot] of [
      ['back', 'backHair'],
      ['front', 'frontHair'],
    ]) {
      const sprite = atlas.sprites.find(({ id }) => id === 'beginner-diagnostic-' + part)
      sprite.attachedAppearance = {
        appearanceId: part + '-only',
        slot,
        label: part,
        attachment: 'head',
        poseSetId: 'beginner',
        poseVersion: 1,
        defaultCalibration: { xPx: part === 'back' ? 8 : 12, yPx: 0, scale: 1 },
        offsetPx: { x: 100, y: 90 },
        originPx: { x: 96.2, y: 36.78 },
      }
    }
    const { catalog } = buildAssetCatalog(input, root, true, development)
    const { select } = createAppearanceCatalog(catalog)
    expect(select({ hairId: 'back-only', faceId: '__proto__' })).toMatchObject({ backHair: { spriteId: 'beginner-diagnostic-back' } })
    expect(select({ hairId: 'front-only', faceId: null })).not.toHaveProperty('backHair')
    expect(select({ hairId: 'front-only', faceId: null })).toMatchObject({ frontHair: { spriteId: 'beginner-diagnostic-front' } })
    const localCalibration = { xPx: 24, yPx: 0, scale: 0.8 }
    const overrides = { hidden: new Set(), calibrations: new Map([['beginner-diagnostic-front', localCalibration]]) }
    const resolveHair = (hairId) => resolveAppearanceLayers(select({ ...defaultAppearance, hairId }), overrides)
    expect(resolveHair('front-only').frontHair.calibration).toEqual(localCalibration)
    expect(resolveHair('back-only').backHair.calibration).toEqual({ xPx: 8, yPx: 0, scale: 1 })
    expect(resolveHair(defaultAppearance.hairId).frontHair.calibration).toEqual({ xPx: 1.5, yPx: 0.5, scale: 1.1 })
    expect(resolveHair('front-only').frontHair.calibration).toEqual(localCalibration)
    expect(resolveHair('unknown')).toMatchObject({ face: { spriteId: 'beginner-face-01' } })
    expect(Object.keys(resolveHair('unknown'))).toEqual(['face'])
    const [back] = atlas.sprites
    atlas.sprites.push({ ...back, id: 'duplicate-diagnostic-back' })
    expect(() => buildAssetCatalog(input, root, true, development)).toThrow(expect.objectContaining({ code: 'DUPLICATE_ID' }))
  })

  test.each([
    [
      'duplicate atlas ID',
      'DUPLICATE_ID',
      (atlas, input) => {
        input.atlases[1].id = atlas.id
      },
    ],
    [
      'duplicate sprite ID',
      'DUPLICATE_ID',
      (atlas) => {
        atlas.sprites.push(atlas.sprites[0])
      },
    ],
    [
      'image dimensions',
      'INVALID_DIMENSIONS',
      (atlas) => {
        atlas.width++
      },
    ],
    [
      'frame bounds',
      'INVALID_DIMENSIONS',
      (atlas) => {
        atlas.sprites[0].clips.idle.frames[0].width = 300
      },
    ],
    [
      'render dimensions',
      'INVALID_DIMENSIONS',
      (atlas) => {
        atlas.sprites[0].renderWidth = 0
      },
    ],
    [
      'source traversal',
      'INVALID_PATH',
      (atlas) => {
        atlas.source = 'images/../village.png'
      },
    ],
    [
      'source URL as file',
      'INVALID_PATH',
      (atlas) => {
        atlas.source = 'https://example.invalid/a.png'
      },
    ],
    [
      'incorrect output path',
      'INVALID_PATH',
      (atlas) => {
        atlas.output = 'game-assets/unrelated.png'
      },
    ],
    [
      'unreviewed bytes',
      'DIGEST_MISMATCH',
      (atlas) => {
        atlas.sha256 = '0'.repeat(64)
      },
    ],
    [
      'missing original source',
      'MISSING_FILE',
      (atlas) => {
        atlas.rights.generator = 'missing.mjs'
      },
    ],
    [
      'missing sprite reference',
      'INVALID_REFERENCE',
      (atlas) => {
        atlas.sprites[0].id = 'wrong-id'
      },
    ],
    [
      'missing animation',
      'INVALID_REFERENCE',
      (atlas) => {
        const sprite = atlas.sprites[0]

        sprite.clips.run = sprite.clips.idle
        delete sprite.clips.idle
      },
    ],
  ])('rejects %s', (_label, code, mutate) => {
    mutate(input.atlases[0], input)
    expect(() => buildAssetCatalog(input, root)).toThrow(expect.objectContaining({ code }))
  })

  test('rejects corrupt PNG data even when presented with its exact digest', () => {
    const atlas = input.atlases[0]
    const bytes = readFileSync(join(root, atlas.source)).subarray(0, 70)
    writeFileSync(join(root, atlas.source), bytes)
    atlas.sha256 = createHash('sha256').update(bytes).digest('hex')
    expect(() => buildAssetCatalog(input, root)).toThrow(expect.objectContaining({ code: 'INVALID_IMAGE' }))
  })
})

describe('licensed submissions', () => {
  beforeEach(() => {
    input.atlases[0].rights = {
      kind: 'licensed',
      creator: 'Example Creator',
      license: 'CC-BY-4.0',
      source: 'https://example.invalid/art/fixture',
      attribution: 'Example Atlas by Example Creator. Retain the original notice.',
      changes: 'Cropped to a spritesheet',
      evidence: 'provenance/test.txt',
    }
    writeFileSync(join(root, 'provenance/test.txt'), 'Synthetic license evidence for schema coverage.')
  })

  test('publishes creator, source, license link, original notice and changes', () => {
    const credits = buildAssetCatalog(input, root).files.get(attributionPath).toString()
    expect(credits).toContain('Example Atlas by Example Creator. Retain the original notice.')
    expect(credits).toContain('Source: https://example.invalid/art/fixture')
    expect(credits).toContain('CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/)')
    expect(credits).toContain('Changes: Cropped to a spritesheet')
  })

  test.each(['unknown', 'CC-BY-NC-4.0', 'CC-BY-ND-4.0', 'all rights reserved'])('rejects unapproved license %s', (license) => {
    input.atlases[0].rights.license = license
    expect(() => buildAssetCatalog(input, root)).toThrow(expect.objectContaining({ code: 'UNAPPROVED_LICENSE' }))
  })

  test('rejects missing required attribution and publication evidence', () => {
    const rights = input.atlases[0].rights
    delete rights.attribution
    expect(() => buildAssetCatalog(input, root)).toThrow(expect.objectContaining({ code: 'MISSING_ATTRIBUTION' }))
    rights.attribution = 'Example Creator'
    rmSync(join(root, rights.evidence))
    expect(() => buildAssetCatalog(input, root)).toThrow(expect.objectContaining({ code: 'MISSING_FILE' }))
  })
})

test('Tiled image references must match a registered tile atlas by bytes and dimensions', () => {
  const assets = buildAssetCatalog(input, root)
  writeFileSync(join(root, 'map.json'), JSON.stringify({ tilesets: [{ source: 'tiles/atlas.tsj' }] }))
  mkdirSync(join(root, 'tiles'))
  const definition = { image: 'atlas.png', imagewidth: 64, imageheight: 48 }
  writeFileSync(join(root, 'tiles/atlas.tsj'), JSON.stringify(definition))
  const image = join(root, 'tiles/atlas.png')
  cpSync(join(root, 'images/field.png'), image)
  expect(() => validateTiledAssetReferences(root, ['map.json'], assets)).toThrow(expect.objectContaining({ code: 'INVALID_REFERENCE' }))
  cpSync(join(root, 'images/village.png'), image)
  expect(() => validateTiledAssetReferences(root, ['map.json'], assets)).not.toThrow()
  writeFileSync(join(root, 'tiles/atlas.tsj'), JSON.stringify({ ...definition, imagewidth: 65 }))
  expect(() => validateTiledAssetReferences(root, ['map.json'], assets)).toThrow(expect.objectContaining({ code: 'INVALID_DIMENSIONS' }))
})

test('visual assets preserve the shipped seven-map hash with the M2.5 Guide placement', () => {
  loadProjectAssets()
  const hash = createHash('sha256').update(serializeMapManifest(loadGrayboxGameData()), 'utf8').digest('hex')
  expect(hash).toBe('ee0a09e481b4d09daa529cf85a08cb7764685edf809f348a6c2dc62dbe94d5aa')
})

test('Vite refuses an unapproved PNG import even when explicitly inlined', async () => {
  writeFileSync(join(root, 'index.html'), '<script type="module" src="/entry.js"></script>')
  writeFileSync(join(root, 'entry.js'), "import image from './images/field.png?inline'; document.body.textContent = image;")
  await expect(build({ configFile: false, root, logLevel: 'silent', plugins: [viesmaAssets()], build: { write: false } })).rejects.toThrow(
    /Unapproved media import/
  )
})

test('Vite skips unapproved public files and rejects additional emitted media', async () => {
  writeFileSync(join(root, 'index.html'), '<main>fixture</main>')
  mkdirSync(join(root, 'public'))
  cpSync(join(root, 'images/field.png'), join(root, 'public/unapproved.png'))
  const config = { configFile: false, root, logLevel: 'silent', build: { write: false } }
  const [result] = [await build({ ...config, plugins: [viesmaAssets()] })].flat()
  expect(result.output.some(({ fileName }) => fileName.endsWith('unapproved.png'))).toBe(false)
  expect(result.output.some(({ fileName }) => fileName.includes('beginner-v2'))).toBe(false)
  for (const id of ['beginner-staff-cast-01', 'thorn-staff-01', 'staff-flame-01', 'fire-impact-01']) {
    expect(
      result.output.filter(({ fileName }) => fileName.includes(`${id}-atlas.`)),
      id
    ).toHaveLength(1)
  }
  expect(result.output.some(({ fileName }) => fileName.includes('lavender'))).toBe(false)
  expect(result.output.some(({ fileName }) => fileName.includes('beginner-modular-body-atlas'))).toBe(true)
  await expect(
    build({
      ...config,
      plugins: [
        viesmaAssets(),
        {
          name: 'unapproved-media-fixture',
          buildStart() {
            this.emitFile({ type: 'asset', fileName: 'unapproved.png', source: 'fixture' })
          },
        },
      ],
    })
  ).rejects.toThrow(/Unapproved media output/)
})
