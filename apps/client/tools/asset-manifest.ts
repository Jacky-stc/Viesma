import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { crc32, inflateSync } from 'node:zlib'
import {
  appearanceSlots,
  beginnerWorldUnitsPerPixel,
  clothingOffsetLimit,
  clothingScaleRange,
  idleAttachmentIds,
  modularBodySlots,
  modularGroupSlots,
  paperDollSlots,
  poseClothingSlots,
  visualIds,
  weaponOffsetLimit,
  weaponScaleRange,
  weaponSlots,
  type AssetAtlas,
  type AssetCatalog,
  type AtlasFrame,
  type AttachedAppearanceAsset,
  type BeginnerAttackPose,
  type BeginnerIdlePose,
  type BeginnerV2Pose,
  type IdleAttachment,
  type ModularBodySlot,
  type ModularDrawSlot,
  type ModularIdlePose,
  type PoseClothing,
  type PoseSpriteLayer,
  type SpriteAsset,
  type SpriteClip,
  type StaffCastClip,
  type StaffCastFrame,
  type TextureImageAsset,
  type WeaponAppearanceAsset,
} from '../src/rendering/assets/catalog.ts'

export const attributionPath = 'game-assets/attribution.txt'
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const maxDimension = 2048
const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const licenses = new Map([
  ['CC0-1.0', 'https://creativecommons.org/publicdomain/zero/1.0/'],
  ['CC-BY-4.0', 'https://creativecommons.org/licenses/by/4.0/'],
])

type AssetErrorCode =
  | 'INVALID_MANIFEST'
  | 'DUPLICATE_ID'
  | 'MISSING_FILE'
  | 'INVALID_PATH'
  | 'INVALID_IMAGE'
  | 'INVALID_DIMENSIONS'
  | 'INVALID_REFERENCE'
  | 'UNAPPROVED_LICENSE'
  | 'MISSING_ATTRIBUTION'
  | 'DIGEST_MISMATCH'

export class AssetValidationError extends Error {
  readonly code: AssetErrorCode

  constructor(code: AssetErrorCode, path: string, message: string) {
    super(`${code} ${path}: ${message}`)
    this.code = code
    this.name = 'AssetValidationError'
  }
}

function fail(code: AssetErrorCode, path: string, message: string): never {
  throw new AssetValidationError(code, path, message)
}

function record(input: unknown, path: string): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) fail('INVALID_MANIFEST', path, 'Expected an object')
  return input as Record<string, unknown>
}

function list(input: unknown, path: string): unknown[] {
  if (!Array.isArray(input) || input.length === 0) fail('INVALID_MANIFEST', path, 'Expected a nonempty array')
  return input
}

function nonempty(input: unknown, path: string, code: AssetErrorCode = 'INVALID_MANIFEST'): string {
  if (typeof input !== 'string' || !input.trim()) fail(code, path, 'Expected nonempty text')
  return input.trim()
}

function assetId(input: unknown, path: string) {
  if (typeof input !== 'string' || !idPattern.test(input)) fail('INVALID_MANIFEST', path, 'Expected lowercase kebab-case ID')
  return input
}

function integer(input: unknown, path: string, min: number, max: number): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min || input > max) {
    fail('INVALID_DIMENSIONS', path, `Expected integer from ${min} to ${max}`)
  }
  return input
}

export function localPath(input: unknown, path: string): string {
  if (typeof input !== 'string' || !/^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/.test(input)) {
    fail('INVALID_PATH', path, 'Expected a lowercase relative file path')
  }
  return input
}

export function readLocalFile(root: string, file: string): Buffer | undefined {
  let target = resolve(root)
  for (const part of localPath(file, file).split('/')) {
    target = resolve(target, part)
    const stat = lstatSync(target, { throwIfNoEntry: false })
    if (!stat) return undefined
    if (stat.isSymbolicLink()) fail('INVALID_PATH', file, 'Symbolic links are not supported in asset sources')
    if (!stat.isDirectory() && !stat.isFile()) fail('INVALID_PATH', file, 'Expected a regular file')
  }
  if (!lstatSync(target).isFile()) fail('INVALID_PATH', file, 'Expected a regular file')
  return readFileSync(target)
}

function requiredFile(root: string, file: string) {
  const data = readLocalFile(root, file)
  if (!data?.length) fail('MISSING_FILE', file, 'Expected a nonempty file')
  return data
}

export function readJson(input: Buffer, path: string): unknown {
  try {
    return JSON.parse(input.toString('utf8'))
  } catch {
    return fail('INVALID_MANIFEST', path, 'Invalid JSON')
  }
}

function sourceUrl(input: unknown, path: string) {
  const value = nonempty(input, path, 'UNAPPROVED_LICENSE')
  if (!URL.canParse(value)) fail('UNAPPROVED_LICENSE', path, 'Expected an HTTPS source URL')
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password) fail('UNAPPROVED_LICENSE', path, 'Expected an HTTPS source URL')
  return url.href
}

function readRights(input: unknown, root: string, path: string) {
  const { kind, creator, license, evidence, attribution, source, changes, generator } = record(input, path)
  if (kind !== 'original' && kind !== 'licensed') fail('UNAPPROVED_LICENSE', path, 'Expected original or licensed provenance')
  const author = nonempty(creator, `${path}.creator`, 'UNAPPROVED_LICENSE')
  const evidencePath = localPath(evidence, `${path}.evidence`)
  if (!evidencePath.startsWith('provenance/') || !/\.(md|txt)$/.test(evidencePath)) {
    fail('INVALID_PATH', path, 'Put evidence under provenance/ as Markdown or text')
  }
  if (!requiredFile(root, evidencePath).toString('utf8').trim()) fail('UNAPPROVED_LICENSE', path, 'Evidence is empty')
  const notice = attribution === undefined ? undefined : nonempty(attribution, `${path}.attribution`, 'MISSING_ATTRIBUTION')
  const url = source === undefined ? undefined : sourceUrl(source, `${path}.source`)
  let generated = ''
  if (generator !== undefined) {
    const generatorPath = localPath(generator, `${path}.generator`)
    requiredFile(root, generatorPath)
    generated = `\nGenerator: ${generatorPath}`
  }
  const evidenceLine = `\nEvidence: ${evidencePath}${generated}${notice ? `\nCredit: ${notice}` : ''}`
  if (kind === 'original') {
    if (license !== 'project-owned') fail('UNAPPROVED_LICENSE', path, 'Expected project-owned rights')
    return `Creator: ${author}\nRights: ${license}${url ? `\nSource: ${url}` : ''}${evidenceLine}`
  }
  const licenseUrl = typeof license === 'string' ? licenses.get(license) : undefined
  if (!licenseUrl) fail('UNAPPROVED_LICENSE', `${path}.license`, 'License is outside the project allowlist')
  if (!url) fail('UNAPPROVED_LICENSE', `${path}.source`, 'Licensed assets require an HTTPS source URL')
  if (license === 'CC-BY-4.0' && !notice) fail('MISSING_ATTRIBUTION', `${path}.attribution`, 'CC BY requires attribution')
  const changeNotice = nonempty(changes, `${path}.changes`, 'MISSING_ATTRIBUTION')
  return `Creator: ${author}\nSource: ${url}\nLicense: ${license} (${licenseUrl})\nChanges: ${changeNotice}${evidenceLine}`
}

function validatePng(data: Buffer, width: number, height: number, path: string) {
  if (
    data.length < 45 ||
    !data.subarray(0, 8).equals(pngSignature) ||
    data.readUInt32BE(8) !== 13 ||
    data.toString('ascii', 12, 16) !== 'IHDR' ||
    crc32(data.subarray(12, 29)) !== data.readUInt32BE(29)
  )
    fail('INVALID_IMAGE', path, 'Expected PNG with an IHDR chunk')
  if (data.readUInt32BE(16) !== width || data.readUInt32BE(20) !== height) {
    fail('INVALID_DIMENSIONS', path, `PNG dimensions disagree with manifest (${width} × ${height})`)
  }
  const channels = data[25] === 6 ? 4 : data[25] === 2 ? 3 : 0
  if (data[24] !== 8 || channels === 0 || data[26] !== 0 || data[27] !== 0 || data[28] !== 0) {
    fail('INVALID_IMAGE', path, 'Expected 8-bit, non-interlaced RGB or RGBA')
  }
  const chunks: Buffer[] = []
  for (let offset = 33; offset + 12 <= data.length;) {
    const length = data.readUInt32BE(offset)
    const type = data.toString('ascii', offset + 4, offset + 8)
    const end = offset + 12 + length
    if (end > data.length || type === 'acTL' || type === 'IHDR') break
    if (crc32(data.subarray(offset + 4, end - 4)) !== data.readUInt32BE(end - 4)) {
      fail('INVALID_IMAGE', path, `Invalid ${type} checksum`)
    }
    if (type === 'IDAT') chunks.push(data.subarray(offset + 8, end - 4))
    if (type === 'IEND' && length === 0 && end === data.length && chunks.length > 0) {
      const rowBytes = 1 + channels * width
      let pixels: Buffer
      try {
        pixels = inflateSync(Buffer.concat(chunks), { maxOutputLength: rowBytes * height })
      } catch {
        return fail('INVALID_IMAGE', path, 'Invalid compressed pixel data')
      }
      if (pixels.length !== rowBytes * height) fail('INVALID_IMAGE', path, 'Incorrect number of pixel rows')
      for (let row = 0; row < height; row++) {
        if (pixels.readUInt8(row * rowBytes) > 4) fail('INVALID_IMAGE', path, 'Invalid PNG row filter')
      }
      return
    }
    offset = end
  }
  fail('INVALID_IMAGE', path, 'Incomplete or unsupported PNG')
}

function readFrame(input: unknown, path: string, width: number, height: number): AtlasFrame {
  const fields = record(input, path)
  const x = integer(fields.x, `${path}.x`, 0, width - 1)
  const y = integer(fields.y, `${path}.y`, 0, height - 1)
  return {
    x,
    y,
    width: integer(fields.width, `${path}.width`, 1, width - x),
    height: integer(fields.height, `${path}.height`, 1, height - y),
  }
}

function readIdlePose(input: unknown, path: string, clip: SpriteClip | undefined, atlasId: string): BeginnerIdlePose {
  const data = record(input, path)
  const { width, height } = record(data.originalSizePx, path)
  const pivot = record(data.pivotPx, path)
  if (
    data.schemaVersion !== 1 ||
    data.poseSetId !== 'beginner' ||
    data.poseVersion !== 1 ||
    data.sourceFacing !== 'left' ||
    width !== 384 ||
    height !== 384 ||
    pivot.x !== 192 ||
    pivot.y !== 320 ||
    data.worldUnitsPerPixel !== 0.3125
  )
    fail('INVALID_MANIFEST', path, 'Expected the Beginner v1 canvas, scale, facing and pivot')
  const idle = record(record(data.clips, path).idle, path)
  const frames = list(idle.frames, path)
  if (idle.loop !== true || !clip?.loop || clip.ticksPerFrame !== 6 || frames.length !== 4 || clip.frames.length !== frames.length) {
    fail('INVALID_MANIFEST', path, 'Expected four looping Idle frames at six ticks each')
  }
  const pivotPx = { x: pivot.x, y: pivot.y }
  return {
    pivotPx,
    worldUnitsPerPixel: data.worldUnitsPerPixel,
    ticksPerFrame: clip.ticksPerFrame,
    frames: frames.map((input, index) => {
      const framePath = `${path}.clips.idle.frames[${index}]`
      const frame = record(input, framePath)
      const order = list(frame.drawOrder, framePath)
      const drawOrder = order.map((slot) => {
        const known = paperDollSlots.find((id) => id === slot)
        if (known === undefined) fail('INVALID_MANIFEST', framePath, 'Unknown Paper Doll slot')
        return known
      })
      if (
        frame.index !== index ||
        frame.durationTicks !== clip.ticksPerFrame ||
        !drawOrder.includes('baseBody') ||
        new Set(drawOrder).size !== drawOrder.length
      ) {
        fail('INVALID_MANIFEST', framePath, 'Invalid Idle index, duration or draw order')
      }
      const layer = record(record(frame.layers, framePath).baseBody, framePath)
      const rect = record(layer.rectPx, framePath)
      const offset = record(layer.offsetPx, framePath)
      const expected = clip.frames[index]
      if (
        layer.atlasId !== atlasId ||
        offset.x !== 8 ||
        offset.y !== 8 ||
        rect.x !== index * 384 + offset.x ||
        rect.y !== offset.y ||
        rect.width !== width - 2 * offset.x ||
        rect.height !== height - 2 * offset.y ||
        !expected ||
        expected.x !== rect.x ||
        expected.y !== rect.y ||
        expected.width !== rect.width ||
        expected.height !== rect.height
      ) {
        fail('INVALID_REFERENCE', framePath, 'Idle pose rect must match its inset atlas frame')
      }
      return {
        offsetPx: { x: offset.x, y: offset.y },
        drawOrder,
        attachments: readPoseAttachments(frame.attachments, framePath, pivotPx),
      }
    }),
  }
}

function readPoseAttachments(input: unknown, path: string, pivot: { readonly x: number; readonly y: number }, soleTolerance = 0) {
  const points = record(input, path)
  function point(id: (typeof idleAttachmentIds)[number]): IdleAttachment {
    const { x, y, rotationDeg } = record(points[id], `${path}.attachments.${id}`)
    if (
      typeof x !== 'number' ||
      !Number.isFinite(x) ||
      x < 0 ||
      x > 384 ||
      typeof y !== 'number' ||
      !Number.isFinite(y) ||
      y < 0 ||
      y > 384 ||
      typeof rotationDeg !== 'number' ||
      !Number.isFinite(rotationDeg) ||
      rotationDeg < 0 ||
      rotationDeg >= 360
    ) {
      fail('INVALID_MANIFEST', path, `Invalid attachment ${id}`)
    }
    return { x, y, rotationDeg }
  }
  const foot = point('foot')
  const nearSole = point('nearSole')
  const farSole = point('farSole')
  if (
    foot.x !== pivot.x ||
    foot.y !== pivot.y ||
    Math.max(nearSole.y, farSole.y) !== pivot.y ||
    Math.min(nearSole.y, farSole.y) < pivot.y - soleTolerance
  ) {
    fail('INVALID_MANIFEST', path, 'Invalid foot attachments')
  }
  return {
    head: point('head'),
    face: point('face'),
    torso: point('torso'),
    mainHand: point('mainHand'),
    offHand: point('offHand'),
    foot,
    nearSole,
    farSole,
  }
}

function readAttachedAppearance(input: unknown, path: string, clips: Readonly<Record<string, SpriteClip>>): AttachedAppearanceAsset {
  const fields = record(input, path)
  const slot = appearanceSlots.find((slot) => slot === fields.slot)
  const attachment = idleAttachmentIds.find((id) => id === fields.attachment)
  const { label } = fields
  if (!slot || !attachment || typeof label !== 'string' || !label.trim()) {
    fail('INVALID_MANIFEST', path, 'Expected an appearance slot, attachment and label')
  }
  const appearanceId = assetId(fields.appearanceId, path)
  const offsetLimit = slot === 'face' ? 32 : 64
  const clip = clips.idle
  const frame = clip?.frames[0]
  if (
    fields.poseSetId !== 'beginner' ||
    fields.poseVersion !== 1 ||
    !frame ||
    clip.frames.length !== 1 ||
    clip.loop ||
    clip.ticksPerFrame !== 1 ||
    Object.keys(clips).length !== 1
  ) {
    fail('INVALID_MANIFEST', path, 'Expected one static frame compatible with the Beginner v1 pose')
  }
  const offset = record(fields.offsetPx, path)
  const origin = record(fields.originPx, path)
  const offsetPx = {
    x: integer(offset.x, path, 8, 384 - 8 - frame.width),
    y: integer(offset.y, path, 8, 384 - 8 - frame.height),
  }
  if (typeof origin.x !== 'number' || !Number.isFinite(origin.x) || typeof origin.y !== 'number' || !Number.isFinite(origin.y)) {
    fail('INVALID_MANIFEST', path, 'Expected a finite origin in trimmed sprite pixels')
  }
  const calibrationPath = `${path}.defaultCalibration`
  const { xPx, yPx, scale } = record(fields.defaultCalibration, calibrationPath)
  if (
    typeof xPx !== 'number' ||
    Math.abs(xPx) > offsetLimit ||
    !Number.isInteger(xPx * 2) ||
    typeof yPx !== 'number' ||
    Math.abs(yPx) > offsetLimit ||
    !Number.isInteger(yPx * 2) ||
    typeof scale !== 'number' ||
    !Number.isFinite(scale) ||
    scale < 0.5 ||
    scale > 1.5
  ) {
    fail('INVALID_MANIFEST', calibrationPath, 'Expected offsets in half logical pixels and a supported uniform scale')
  }
  return {
    appearanceId,
    label,
    slot,
    attachment,
    offsetPx,
    originPx: { x: origin.x, y: origin.y },
    defaultCalibration: { xPx, yPx, scale },
  }
}

function readWeaponAppearance(input: unknown, path: string, clips: Readonly<Record<string, SpriteClip>>): WeaponAppearanceAsset {
  const fields = record(input, path)
  const label = nonempty(fields.label, `${path}.label`)
  const slot = weaponSlots.find((entry) => entry === fields.defaultSlot)
  const clip = clips.idle
  const frame = clip?.frames[0]
  if (
    !slot ||
    fields.attachment !== 'mainHand' ||
    fields.poseSetId !== 'beginner' ||
    fields.poseVersion !== 1 ||
    !frame ||
    clip.frames.length !== 1 ||
    clip.loop ||
    clip.ticksPerFrame !== 1 ||
    Object.keys(clips).length !== 1
  ) {
    fail('INVALID_MANIFEST', path, 'Expected a static Beginner weapon attached to mainHand')
  }
  const { width, height } = frame
  function readTrimmedPoint(value: unknown, key: string, pixelEdge = false) {
    const { x, y } = record(value, `${path}.${key}`)
    if (
      typeof x !== 'number' ||
      !Number.isFinite(x) ||
      x < 0 ||
      x > width ||
      (!pixelEdge && x === width) ||
      typeof y !== 'number' ||
      !Number.isFinite(y) ||
      y < 0 ||
      y > height ||
      (!pixelEdge && y === height)
    ) {
      fail('INVALID_MANIFEST', `${path}.${key}`, 'Expected a point within the trimmed weapon frame')
    }
    return { x, y }
  }
  const lengthWorldUnits = integer(fields.lengthWorldUnits, path, 1, maxDimension)
  const common = {
    appearanceId: assetId(fields.appearanceId, path),
    label,
    attachment: 'mainHand' as const,
    defaultSlot: slot,
    lengthWorldUnits,
    defaultLengthWorldUnits: integer(
      fields.defaultLengthWorldUnits ?? lengthWorldUnits,
      `${path}.defaultLengthWorldUnits`,
      1,
      maxDimension
    ),
  }
  if (fields.staff !== undefined) {
    const staff = record(fields.staff, `${path}.staff`)
    if (
      staff.nativeAxis !== '+X' ||
      slot !== 'weaponBack' ||
      fields.originPx !== undefined ||
      fields.bladeTipPx !== undefined ||
      fields.defaultCalibration !== undefined
    ) {
      fail('INVALID_MANIFEST', path, 'Expected +X staff geometry and shared weapon length')
    }
    const bottomPx = readTrimmedPoint(staff.bottomPx, 'staff.bottomPx')
    const gripPx = readTrimmedPoint(staff.gripPx, 'staff.gripPx')
    const castOriginPx = readTrimmedPoint(staff.castOriginPx, 'staff.castOriginPx')
    const silhouettePx = list(staff.silhouettePx, `${path}.staff.silhouettePx`).map((point, index) =>
      readTrimmedPoint(point, `staff.silhouettePx[${index}]`, true)
    )
    if (silhouettePx.length < 3 || silhouettePx.length > 128 || bottomPx.x >= gripPx.x || gripPx.x >= castOriginPx.x) {
      fail('INVALID_MANIFEST', path, 'Expected a staff outline and anchors in native bottom, grip and orb order')
    }
    return {
      ...common,
      staff: { nativeAxis: '+X', bottomPx, gripPx, castOriginPx, silhouettePx },
      nativeAxisDeg: 0,
      defaultCalibration: { xPx: 0, yPx: 0, scale: 1, rotationDeg: 0 },
    }
  }
  const originPx = readTrimmedPoint(fields.originPx, 'originPx')
  const bladeTipPx = readTrimmedPoint(fields.bladeTipPx, 'bladeTipPx')
  const deltaX = bladeTipPx.x - originPx.x
  const deltaY = bladeTipPx.y - originPx.y
  if (deltaX === 0 && deltaY === 0) fail('INVALID_MANIFEST', path, 'Expected distinct weapon grip and blade tip')
  return {
    ...common,
    originPx,
    bladeTipPx,
    nativeAxisDeg: (Math.atan2(deltaY, deltaX) * 180) / Math.PI,
    defaultCalibration: readWeaponCalibration(fields.defaultCalibration, `${path}.defaultCalibration`),
  }
}

function readWeaponCalibration(input: unknown, path: string) {
  const { xPx, yPx, scale, rotationDeg } = record(input, path)
  if (
    typeof xPx !== 'number' ||
    !Number.isInteger(xPx * 2) ||
    Math.abs(xPx) > weaponOffsetLimit ||
    typeof yPx !== 'number' ||
    !Number.isInteger(yPx * 2) ||
    Math.abs(yPx) > weaponOffsetLimit ||
    typeof scale !== 'number' ||
    !Number.isFinite(scale) ||
    scale < weaponScaleRange[0] ||
    scale > weaponScaleRange[1] ||
    typeof rotationDeg !== 'number' ||
    !Number.isFinite(rotationDeg) ||
    Math.abs(rotationDeg) > 180
  ) {
    fail('INVALID_MANIFEST', path, 'Expected supported weapon offsets, uniform scale and rotation')
  }
  return { xPx, yPx, scale, rotationDeg }
}

function idleFrames(input: unknown, path: string) {
  const clips = record(input, path)
  const frames = list(record(clips.idle, path).frames, path)
  if (Object.keys(clips).length !== 1 || frames.length !== 4) fail('INVALID_MANIFEST', path, 'Expected exactly four Idle frames')
  return frames
}

function createPoseLayerReader(sprites: readonly SpriteAsset[], width: number, height: number, staticPreview = false, canvasSize = 384) {
  const byId = new Map(sprites.map((sprite) => [sprite.id, sprite]))
  const bounds = { left: canvasSize, top: canvasSize, right: 0, bottom: 0 }

  function readLayer(input: unknown, path: string, index: number): PoseSpriteLayer {
    const fields = record(input, path)
    const spriteId = assetId(fields.spriteId, path)
    const sprite = byId.get(spriteId)
    const clip = sprite?.clips.idle
    const frame = clip?.frames[index]
    if (
      sprite?.type !== 'player' ||
      !frame ||
      clip.frames.length !== (staticPreview ? 1 : 4) ||
      clip.loop === staticPreview ||
      clip.ticksPerFrame !== (staticPreview ? 1 : 6) ||
      fields.frameIndex !== undefined ||
      fields.textureFrameIndex !== undefined ||
      frame.x < 2 ||
      frame.y < 2 ||
      frame.x + frame.width + 2 > width ||
      frame.y + frame.height + 2 > height
    ) {
      fail(
        'INVALID_REFERENCE',
        path,
        staticPreview
          ? 'Expected a static pose frame with two-pixel padding'
          : 'Expected the same Idle frame in the modular development atlas with two-pixel padding'
      )
    }
    const offset = record(fields.offsetPx, path)
    const x = integer(offset.x, path, 8, canvasSize - 8 - frame.width)
    const y = integer(offset.y, path, 8, canvasSize - 8 - frame.height)
    bounds.left = Math.min(bounds.left, x)
    bounds.top = Math.min(bounds.top, y)
    bounds.right = Math.max(bounds.right, x + frame.width)
    bounds.bottom = Math.max(bounds.bottom, y + frame.height)
    return { kind: 'pose', spriteId, offsetPx: { x, y } }
  }

  function paddedBounds(): AtlasFrame {
    const { left, top, right, bottom } = bounds
    return { x: left - 2, y: top - 2, width: right - left + 4, height: bottom - top + 4 }
  }
  return { readLayer, paddedBounds }
}

function readBeginnerV2(input: unknown, path: string, sprites: readonly SpriteAsset[], width: number, height: number): BeginnerV2Pose {
  const pose = record(input, path)
  const layers = record(pose.layers, `${path}.layers`)
  const { readLayer, paddedBounds } = createPoseLayerReader(sprites, width, height, true, 512)
  const part = (slot: ModularBodySlot) => readLayer(layers[slot], `${path}.layers.${slot}`, 0)
  const body = {
    head: part('head'),
    torso: part('torso'),
    farArm: part('farArm'),
    nearArm: part('nearArm'),
    farLeg: part('farLeg'),
    nearLeg: part('nearLeg'),
  }
  const drawOrder = list(pose.drawOrder, `${path}.drawOrder`).map((value) => {
    const slot = modularBodySlots.find((slot) => slot === value)
    if (!slot) fail('INVALID_MANIFEST', path, 'Unknown V2 body slot')
    return slot
  })
  if (
    Object.keys(layers).length !== modularBodySlots.length ||
    new Set(Object.values(body).map(({ spriteId }) => spriteId)).size !== modularBodySlots.length ||
    drawOrder.length !== modularBodySlots.length ||
    new Set(drawOrder).size !== modularBodySlots.length
  ) {
    fail('INVALID_MANIFEST', path, 'Expected six distinct V2 body layers and their draw order')
  }
  const boundsPx = paddedBounds()
  const pivot = record(pose.pivotPx, `${path}.pivotPx`)
  const x = integer(pivot.x, `${path}.pivotPx.x`, boundsPx.x + 2, boundsPx.x + boundsPx.width - 2)
  const y = boundsPx.y + boundsPx.height - 2
  if (pivot.y !== y) fail('INVALID_MANIFEST', path, 'Expected the V2 pivot at the bottom edge of the body')

  const hairPath = `${path}.hair`
  const hair = record(pose.hair, hairPath)
  const { label } = hair
  if (typeof label !== 'string' || !label.trim()) fail('INVALID_MANIFEST', hairPath, 'Expected a hairstyle label')
  const hairLayers = record(hair.layers, `${hairPath}.layers`)
  const backHair = readLayer(hairLayers.backHair, `${hairPath}.layers.backHair`, 0)
  const frontHair = readLayer(hairLayers.frontHair, `${hairPath}.layers.frontHair`, 0)
  if (Object.keys(hairLayers).length !== 2) fail('INVALID_MANIFEST', hairPath, 'Expected two V2 hair layers')
  const facePath = `${path}.face`
  const face = record(pose.face, facePath)
  const faceLabel = face.label
  if (typeof faceLabel !== 'string' || !faceLabel.trim()) fail('INVALID_MANIFEST', facePath, 'Expected a face label')
  const faceLayer = readLayer(face.layer, `${facePath}.layer`, 0)
  const spriteIds = new Set([...Object.values(body), backHair, frontHair, faceLayer].map(({ spriteId }) => spriteId))
  if (sprites.length !== modularBodySlots.length + 3 || spriteIds.size !== sprites.length) {
    fail('INVALID_MANIFEST', path, 'Expected distinct body, hair and face sprites')
  }
  return {
    pivotPx: { x, y },
    heightPx: boundsPx.height - 4,
    body: { boundsPx, drawOrder: ['backHair', ...drawOrder, 'face', 'frontHair'], layers: body },
    hair: { appearanceId: assetId(hair.appearanceId, hairPath), label, layers: { backHair, frontHair } },
    face: { appearanceId: assetId(face.appearanceId, facePath), label: faceLabel, layer: faceLayer },
  }
}

function readBeginnerCanvas(fields: Record<string, unknown>, path: string) {
  const size = record(fields.originalSizePx, path)
  const pivot = record(fields.pivotPx, path)
  if (
    size.width !== 384 ||
    size.height !== 384 ||
    pivot.x !== 192 ||
    pivot.y !== 320 ||
    fields.sourceFacing !== 'left' ||
    fields.worldUnitsPerPixel !== beginnerWorldUnitsPerPixel
  ) {
    fail('INVALID_MANIFEST', path, 'Expected the Beginner canvas, scale, facing and pivot')
  }
  return { x: pivot.x, y: pivot.y }
}

function readBeginnerAttackFrame(
  input: unknown,
  path: string,
  sprites: readonly SpriteAsset[],
  width: number,
  height: number
): Omit<BeginnerAttackPose, 'index' | 'durationTicks'> {
  const fields = record(input, path)
  const pivot = readBeginnerCanvas(fields, path)
  const attachments = readPoseAttachments(fields.attachments, path, pivot, 3)
  const { readLayer, paddedBounds } = createPoseLayerReader(sprites, width, height, true)
  const layers = record(fields.layers, path)
  function layer(slot: string) {
    return readLayer(layers[slot], `${path}.layers.${slot}`, 0)
  }
  const parts = {
    head: layer('head'),
    torso: layer('torso'),
    farArm: layers.farArm === null ? null : layer('farArm'),
    nearArm: layer('nearArm'),
    farLeg: layer('farLeg'),
    nearLeg: layer('nearLeg'),
  }
  const boundsPx = paddedBounds()
  const base = layer('baseBody')
  const source = layer('sourceBody')
  const visibleParts = [base, source, ...Object.values(parts)].filter((part) => part !== null)
  if (
    sprites.length !== visibleParts.length ||
    Object.keys(layers).length !== 8 ||
    new Set(visibleParts.map(({ spriteId }) => spriteId)).size !== sprites.length
  ) {
    fail('INVALID_REFERENCE', path, 'Expected distinct full, source and visible modular attack sprites')
  }
  const fullOrder = ['backHair', 'weaponBack', 'baseBody', 'face', 'frontHair', 'weaponFront'] as const
  const modularOrder = [
    'backHair',
    'farArm',
    'farLeg',
    'nearLeg',
    'torso',
    'weaponBack',
    'nearArm',
    'head',
    'face',
    'frontHair',
    'weaponFront',
  ] as const
  const visibleOrder = modularOrder.filter((slot) => slot !== 'farArm' || parts.farArm !== null)
  for (const [raw, expected] of [
    [fields.fullDrawOrder, fullOrder],
    [fields.drawOrder, visibleOrder],
  ] as const) {
    const order = list(raw, path)
    if (order.length !== expected.length || expected.some((slot, index) => slot !== order[index])) {
      fail('INVALID_MANIFEST', path, 'Unexpected attack frame draw order')
    }
  }
  const calibration = record(fields.weaponCalibration, path)
  const slot = weaponSlots.find((value) => value === calibration.slot)
  if (!slot) fail('INVALID_MANIFEST', path, 'Expected a weapon slot')
  return {
    baseSpriteId: base.spriteId,
    sourceSpriteId: source.spriteId,
    full: { offsetPx: base.offsetPx, drawOrder: fullOrder, attachments },
    source: { offsetPx: source.offsetPx, drawOrder: fullOrder, attachments },
    modular: { boundsPx, drawOrder: visibleOrder, layers: parts },
    weaponCalibration: {
      ...readWeaponCalibration(calibration, `${path}.weaponCalibration`),
      lengthWorldUnits: integer(calibration.lengthWorldUnits, path, 1, maxDimension),
      slot,
    },
  }
}

function readBeginnerAttack(input: unknown, path: string, sprites: readonly SpriteAsset[], width: number, height: number) {
  const fields = record(input, path)
  const frames = list(fields.frames, path)
  if (frames.length !== 3) fail('INVALID_MANIFEST', path, 'Expected Windup, Strike and Recovery')
  let used = 0
  const result = frames.map((raw, index) => {
    const framePath = `${path}.frames[${index}]`
    const frame = record(raw, framePath)
    if (frame.index !== index) fail('INVALID_MANIFEST', framePath, 'Expected consecutive attack frames')
    const frameSprites = sprites.filter(({ id }) => id.startsWith(`beginner-one-hand-slash-02-f${index}-`))
    used += frameSprites.length
    const durationTicks = integer(frame.durationTicks, framePath, 1, 14)
    const parsed = readBeginnerAttackFrame({ ...fields, ...frame }, framePath, frameSprites, width, height)
    return { ...parsed, index, durationTicks } satisfies BeginnerAttackPose
  })
  if (
    used !== sprites.length ||
    result.reduce((ticks, frame) => ticks + frame.durationTicks, 0) !== 14 ||
    result[0]?.durationTicks !== 4 ||
    result[1]?.durationTicks !== 3
  ) {
    fail('INVALID_MANIFEST', path, 'Expected registered frames on the 4/3/7 visual timeline')
  }
  return result
}

function readStaffCast(input: unknown, path: string, sprites: readonly SpriteAsset[], width: number, height: number): StaffCastClip {
  const fields = record(input, path)
  readBeginnerCanvas(fields, path)
  const sourceFps = integer(fields.sourceFps, `${path}.sourceFps`, 1, 120)
  const frames = list(fields.frames, `${path}.frames`)
  if (frames.length !== 3) fail('INVALID_MANIFEST', path, 'Expected Windup, Release and Recovery')
  const drawOrder = [
    'backHair',
    'head',
    'farArm',
    'farLeg',
    'nearLeg',
    'torso',
    'face',
    'frontHair',
    'weaponFront',
    'weaponBack',
    'nearArm',
  ] as const
  const sharedReader = createPoseLayerReader(sprites, width, height, true)
  const used = new Set<string>()
  function readFrame(index: number, name: string) {
    const framePath = `${path}.frames[${index}]`
    const frame = record(frames[index], framePath)
    const order = list(frame.drawOrder, framePath)
    const slot = frame.slot
    const { x, y, rotationDeg } = record(frame.mainHand, `${framePath}.mainHand`)
    if (
      frame.index !== index ||
      frame.name !== name ||
      frame.scale !== undefined ||
      frame.lengthWorldUnits !== undefined ||
      slot !== 'weaponBack' ||
      drawOrder.length !== order.length ||
      drawOrder.some((value, i) => value !== order[i]) ||
      typeof x !== 'number' ||
      x < 0 ||
      x > 384 ||
      !Number.isFinite(x) ||
      typeof y !== 'number' ||
      y < 0 ||
      y > 384 ||
      !Number.isFinite(y) ||
      typeof rotationDeg !== 'number' ||
      Math.abs(rotationDeg) > 180 ||
      !Number.isFinite(rotationDeg)
    ) {
      fail('INVALID_MANIFEST', framePath, 'Expected a PXO frame, one hand transform and its weapon slot')
    }
    const duration = frame.duration
    if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || duration > 120) {
      fail('INVALID_MANIFEST', framePath, 'Expected a positive PXO frame duration multiplier')
    }
    const layers = record(frame.layers, `${framePath}.layers`)
    const frameReader = createPoseLayerReader(sprites, width, height, true)
    function readLayer(key: string, body: boolean) {
      const layerPath = `${framePath}.layers.${key}`
      const layer = frameReader.readLayer(layers[key], layerPath, 0)
      unique(used, layer.spriteId, layerPath)
      if (body) sharedReader.readLayer(layers[key], layerPath, 0)
      return layer
    }
    const bodyLayers = {
      head: readLayer('head', true),
      torso: readLayer('torso', true),
      nearArm: readLayer('nearArm', true),
      farArm: readLayer('farArm', true),
      nearLeg: readLayer('nearLeg', true),
      farLeg: readLayer('farLeg', true),
    }
    const bounds = frameReader.paddedBounds()
    const bodyBoundsPx = { x: bounds.x + 2, y: bounds.y + 2, width: bounds.width - 4, height: bounds.height - 4 }
    const body = readLayer('baseBody', false)
    const reference = readLayer('sourceBody', false)
    if (Object.keys(layers).length !== 8) fail('INVALID_MANIFEST', framePath, 'Expected six PXO layers and two comparison frames')
    // PXO 的 duration 乘上來源每格時間，再換算為預覽 ticks。
    return {
      pose: { index, name, body, reference, bodyBoundsPx, mainHand: { x, y, rotationDeg }, slot } satisfies Omit<StaffCastFrame, 'modular'>,
      bodyLayers,
      ticks: (duration * 30) / sourceFps,
    }
  }
  const windup = readFrame(0, 'Windup')
  const release = readFrame(1, 'Release')
  const recovery = readFrame(2, 'Recovery')
  if (used.size !== sprites.length) fail('INVALID_REFERENCE', path, 'Expected every atlas sprite to belong to one staff frame layer')
  const boundsPx = sharedReader.paddedBounds()
  function toPose({ bodyLayers, pose }: typeof windup): StaffCastFrame {
    return { ...pose, modular: { boundsPx, drawOrder, layers: bodyLayers } }
  }
  return {
    weaponAppearanceId: assetId(fields.weaponAppearanceId, path),
    sourceFps,
    durationsTicks: [windup.ticks, release.ticks, recovery.ticks],
    frames: [toPose(windup), toPose(release), toPose(recovery)],
  }
}

function readClothingFrames(
  input: unknown,
  path: string,
  readLayer: ReturnType<typeof createPoseLayerReader>['readLayer'],
  forbiddenBodyIds?: ReadonlySet<string>
): PoseClothing {
  const clothing = record(input, path)
  const clothingFrames = idleFrames(clothing.clips, path).map((raw, index) => {
    const framePath = `${path}.clips.idle.frames[${index}]`
    const frame = record(raw, framePath)
    const layers = record(frame.layers, framePath)
    if (frame.index !== index || Object.keys(layers).length !== poseClothingSlots.length) {
      fail('INVALID_MANIFEST', framePath, 'Expected all diagnostic slots with a sprite or an explicit null')
    }
    function part(slot: (typeof poseClothingSlots)[number]) {
      if (layers[slot] === null && forbiddenBodyIds) return null
      const layer = readLayer(layers[slot], `${framePath}.layers.${slot}`, index)
      if (forbiddenBodyIds?.has(layer.spriteId)) fail('INVALID_REFERENCE', framePath, 'Expected a diagnostic clothing sprite')
      return layer
    }
    return { upperClothing: part('upperClothing'), farSleeve: part('farSleeve'), nearSleeve: part('nearSleeve') }
  })
  return {
    appearanceId: assetId(clothing.appearanceId, path),
    label: nonempty(clothing.label, path),
    frames: clothingFrames,
  }
}

function readPoseClothing(input: unknown, path: string, sprites: readonly SpriteAsset[], width: number, height: number, torsoId: string) {
  const fields = record(input, path)
  if (fields.poseSetId !== 'beginner' || fields.poseVersion !== 2) fail('INVALID_MANIFEST', path, 'Expected Beginner pose version 2')
  const { readLayer, paddedBounds } = createPoseLayerReader(sprites, width, height)
  const clothing = readClothingFrames(input, path, readLayer)
  const first = clothing.frames[0]
  if (
    first?.upperClothing?.spriteId !== torsoId ||
    new Set(poseClothingSlots.map((slot) => first[slot]?.spriteId)).size !== poseClothingSlots.length ||
    !clothing.frames.every((frame) => poseClothingSlots.every((slot) => frame[slot]?.spriteId === first[slot]?.spriteId))
  ) {
    fail('INVALID_REFERENCE', path, 'Expected three distinct, stable clothing sprites with the torso as owner')
  }
  const origin = record(fields.originPx, path)
  const { xPx, yPx, scale } = record(fields.defaultCalibration, path)
  if (
    typeof xPx !== 'number' ||
    !Number.isInteger(xPx * 2) ||
    Math.abs(xPx) > clothingOffsetLimit ||
    typeof yPx !== 'number' ||
    !Number.isInteger(yPx * 2) ||
    Math.abs(yPx) > clothingOffsetLimit ||
    typeof scale !== 'number' ||
    !Number.isFinite(scale) ||
    scale < clothingScaleRange[0] ||
    scale > clothingScaleRange[1]
  ) {
    fail('INVALID_MANIFEST', path, 'Invalid whole-garment calibration')
  }
  return {
    ...clothing,
    fitting: {
      boundsPx: paddedBounds(),
      originPx: { x: integer(origin.x, path, 8, 376), y: integer(origin.y, path, 8, 376) },
      defaultCalibration: { xPx, yPx, scale },
    },
  }
}

function readModularIdlePose(
  input: unknown,
  path: string,
  sprites: readonly SpriteAsset[],
  width: number,
  height: number
): ModularIdlePose {
  const pose = record(input, path)
  const { readLayer, paddedBounds } = createPoseLayerReader(sprites, width, height)
  if (pose.schemaVersion !== 2 || pose.poseVersion !== 2 || pose.poseSetId !== 'beginner') {
    fail('INVALID_MANIFEST', path, 'Expected the Beginner modular Idle pose')
  }

  const bodyIds = new Map<string, string>()
  const frames = idleFrames(pose.clips, path).map((raw, index) => {
    const framePath = `${path}.clips.idle.frames[${index}]`
    const frame = record(raw, framePath)
    const layers = record(frame.layers, framePath)
    const drawOrder = list(frame.drawOrder, framePath).map((value) => {
      const slot = [...paperDollSlots, ...modularBodySlots, ...poseClothingSlots].find((slot) => slot === value)
      if (!slot || slot === 'baseBody') fail('INVALID_MANIFEST', framePath, 'Unknown modular draw slot')
      return slot
    })
    const groups = drawOrder.map((slot) => modularGroupSlots.has(slot))
    const first = groups.indexOf(true)
    const last = groups.lastIndexOf(true)
    if (
      frame.index !== index ||
      Object.keys(layers).length !== modularBodySlots.length ||
      new Set(drawOrder).size !== drawOrder.length ||
      ![...modularBodySlots, ...poseClothingSlots].every((slot) => drawOrder.some((drawSlot) => drawSlot === slot)) ||
      groups.slice(first, last + 1).includes(false) ||
      drawOrder.indexOf('backHair') < 0 ||
      drawOrder.indexOf('backHair') >= first ||
      drawOrder.indexOf('face') <= last ||
      drawOrder.indexOf('frontHair') <= drawOrder.indexOf('face')
    ) {
      fail('INVALID_MANIFEST', framePath, 'Expected six body parts and the contiguous clothing order between back hair and face')
    }
    function part(slot: (typeof modularBodySlots)[number]) {
      const layer = readLayer(layers[slot], `${framePath}.layers.${slot}`, index)
      if (index === 0) bodyIds.set(slot, layer.spriteId)
      else if (bodyIds.get(slot) !== layer.spriteId) fail('INVALID_REFERENCE', framePath, 'Body slot changes sprite across Idle frames')
      return layer
    }
    return {
      drawOrder: drawOrder satisfies readonly ModularDrawSlot[],
      layers: {
        head: part('head'),
        torso: part('torso'),
        farArm: part('farArm'),
        nearArm: part('nearArm'),
        farLeg: part('farLeg'),
        nearLeg: part('nearLeg'),
      },
    }
  })
  const distinctBody = new Set(bodyIds.values())
  if (distinctBody.size !== modularBodySlots.length || bodyIds.get('head') !== visualIds.beginnerModular) {
    fail('INVALID_REFERENCE', path, 'Expected six distinct modular body sprites')
  }
  const clothing = pose.clothing === undefined ? undefined : readClothingFrames(pose.clothing, `${path}.clothing`, readLayer, distinctBody)
  return { boundsPx: paddedBounds(), frames, ...(clothing && { clothing }) }
}

function readSprite(input: unknown, path: string, width: number, height: number, atlasId: string): SpriteAsset {
  const fields = record(input, path)
  const id = assetId(fields.id, `${path}.id`)
  const type = fields.type
  if (type !== 'player' && type !== 'monster' && type !== 'tile' && type !== 'npc' && type !== 'loot' && type !== 'effect') {
    fail('INVALID_MANIFEST', path, 'Unknown sprite type')
  }
  const clips = Object.fromEntries(
    Object.entries(record(fields.clips, `${path}.clips`))
      .sort(([a], [b]) => compare(a, b))
      .map(([key, input]) => {
        const clipPath = `${path}.clips.${assetId(key, path)}`
        const value = record(input, clipPath)
        if (typeof value.loop !== 'boolean') fail('INVALID_MANIFEST', clipPath, 'Expected a loop flag')
        const frames = list(value.frames, `${clipPath}.frames`).map((frame, index) =>
          readFrame(frame, `${clipPath}.frames[${index}]`, width, height)
        )
        return [key, { frames, ticksPerFrame: integer(value.ticksPerFrame, `${clipPath}.ticksPerFrame`, 1, 300), loop: value.loop }]
      })
  )
  if (Object.keys(clips).length === 0) fail('INVALID_MANIFEST', path, 'Expected at least one clip')
  const idlePose = id === visualIds.beginnerIdle ? readIdlePose(fields.idlePose, `${path}.idlePose`, clips.idle, atlasId) : undefined
  const attachedAppearance =
    fields.attachedAppearance !== undefined
      ? readAttachedAppearance(fields.attachedAppearance, `${path}.attachedAppearance`, clips)
      : undefined
  const weaponAppearance =
    fields.weaponAppearance !== undefined ? readWeaponAppearance(fields.weaponAppearance, `${path}.weaponAppearance`, clips) : undefined
  if (attachedAppearance && weaponAppearance) fail('INVALID_MANIFEST', path, 'Expected a single appearance category per sprite')
  return {
    id,
    type,
    renderWidth: integer(fields.renderWidth, `${path}.renderWidth`, 1, maxDimension),
    renderHeight: integer(fields.renderHeight, `${path}.renderHeight`, 1, maxDimension),
    clips,
    ...(idlePose && { idlePose }),
    ...(attachedAppearance && { attachedAppearance }),
    ...(weaponAppearance && { weaponAppearance }),
  }
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}

function unique(keys: Set<string>, value: string, path: string) {
  if (keys.has(value)) fail('DUPLICATE_ID', path, `Duplicate value "${value}"`)
  keys.add(value)
}

function validateCoverage(atlases: readonly AssetAtlas[], staffCast?: StaffCastClip) {
  const sprites = new Map(atlases.flatMap(({ sprites }) => sprites.map((sprite) => [sprite.id, sprite] as const)))
  const pose = sprites.get(visualIds.beginnerIdle)?.idlePose
  const modular = sprites.get(visualIds.beginnerModular)?.modularIdlePose
  if (modular && !pose) {
    fail('INVALID_REFERENCE', visualIds.beginnerModular, 'Expected the shared Beginner Idle timing and attachments')
  }
  const appearanceParts = new Set<string>()
  const appearanceLabels = new Map<string, string>()
  const clothingIds = new Set(modular?.clothing ? [modular.clothing.appearanceId] : [])
  const weaponIds = new Set<string>()
  for (const { id, attachedAppearance: part, poseClothing, weaponAppearance } of sprites.values()) {
    if (weaponAppearance) {
      unique(weaponIds, weaponAppearance.appearanceId, id)
      if (
        !weaponAppearance.staff &&
        (!pose?.frames.every(({ drawOrder }) => weaponSlots.every((slot) => drawOrder.includes(slot))) ||
          !modular?.frames.every(({ drawOrder }) => weaponSlots.every((slot) => drawOrder.includes(slot))))
      ) {
        fail('INVALID_REFERENCE', id, 'Weapon fitting requires both weapon slots in the shared Idle poses')
      }
    }
    if (poseClothing) {
      if (!modular) fail('INVALID_REFERENCE', id, 'Clothing requires the Beginner modular pose')
      unique(clothingIds, poseClothing.appearanceId, id)
    }
    if (!part) continue
    const { appearanceId, slot, attachment, label } = part
    unique(appearanceParts, `${slot}/${appearanceId}`, id)
    const key = `${slot === 'face' ? 'face' : 'hair'}/${appearanceId}`
    if (appearanceLabels.has(key) && appearanceLabels.get(key) !== label) {
      fail('INVALID_REFERENCE', id, 'Expected matching labels for the same appearance')
    }
    appearanceLabels.set(key, label)
    const anchor = pose?.frames[0]?.attachments[attachment]
    if (
      !anchor ||
      !pose?.frames.every(({ drawOrder }) => drawOrder.includes(slot)) ||
      Math.abs(part.offsetPx.x + part.originPx.x - anchor.x) > 0.001 ||
      Math.abs(part.offsetPx.y + part.originPx.y - anchor.y) > 0.001
    ) {
      fail('INVALID_REFERENCE', id, 'Expected the attached origin and slot to match the Beginner Idle pose')
    }
  }
  if (
    staffCast &&
    (!pose ||
      ![...sprites.values()].some(
        ({ weaponAppearance }) => weaponAppearance?.staff && weaponAppearance.appearanceId === staffCast.weaponAppearanceId
      ))
  ) {
    fail('INVALID_REFERENCE', staffCast.weaponAppearanceId, 'Staff Cast requires the shared Beginner pivot and a registered staff weapon')
  }
  const required = [
    { id: visualIds.guide, type: 'npc', clips: ['idle'] },
    { id: visualIds.trailTile, type: 'tile', clips: ['idle'] },
    { id: visualIds.loot, type: 'loot', clips: ['idle'] },
    ...Object.values(visualIds.monsters).map((id) => ({ id, type: 'monster', clips: ['idle'] })),
  ]
  for (const { id, type, clips } of required) {
    const sprite = sprites.get(id)
    if (sprite?.type !== type) fail('INVALID_REFERENCE', id, `Expected a registered ${type} sprite`)
    for (const clip of clips) {
      if (!Object.hasOwn(sprite.clips, clip)) fail('INVALID_REFERENCE', id, `Missing animation "${clip}"`)
    }
  }
}

export function buildAssetCatalog(input: unknown, root: string, development = false, ...experimentalAtlases: unknown[]) {
  const manifest = record(input, 'manifest')
  if (manifest.schemaVersion !== 1) fail('INVALID_MANIFEST', 'schemaVersion', 'Expected schema version 1')
  const definitions = [...list(manifest.atlases, 'atlases')]
  const productionAtlasCount = definitions.length
  for (const experimentalAtlas of experimentalAtlases) {
    const extra = record(experimentalAtlas, 'experimental atlas manifest')
    if (extra.schemaVersion !== 1) fail('INVALID_MANIFEST', 'experimental atlas schemaVersion', 'Expected schema version 1')
    definitions.push(...list(extra.atlases, 'experimental atlases'))
  }
  const ids = new Set<string>()
  const sources = new Set<string>()
  const files = new Map<string, Buffer>()
  let beginnerAttack: readonly BeginnerAttackPose[] | undefined
  let beginnerV2: BeginnerV2Pose | undefined
  let staffCast: StaffCastClip | undefined
  const entries = definitions
    .map((input, i) => {
      const path = `atlases[${i}]`
      const value = record(input, path)
      const id = assetId(value.id, `${path}.id`)
      unique(ids, id, path)
      if (value.type !== 'atlas') fail('INVALID_MANIFEST', path, 'Expected an atlas')
      const source = localPath(value.source, `${path}.source`)
      if (!source.startsWith('images/') || !source.endsWith('.png')) fail('INVALID_PATH', path, 'Expected images/*.png')
      unique(sources, source, path)
      if (value.output !== `game-assets/${id}.png`) fail('INVALID_PATH', path, 'Output must match the atlas ID')
      if (typeof value.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.sha256)) fail('INVALID_MANIFEST', path, 'Expected SHA-256')
      if (value.optionalInDevelopment !== undefined && typeof value.optionalInDevelopment !== 'boolean') {
        fail('INVALID_MANIFEST', path, 'Expected a boolean optionalInDevelopment flag')
      }
      const width = integer(value.width, `${path}.width`, 1, maxDimension)
      const height = integer(value.height, `${path}.height`, 1, maxDimension)
      const credit = readRights(value.rights, root, `${path}.rights`)
      const spriteDefinitions = list(value.sprites, `${path}.sprites`)
      const sprites = spriteDefinitions
        .map((sprite, index) => {
          const entry = readSprite(sprite, `${path}.sprites[${index}]`, width, height, id)
          if (entry.idlePose && (i < productionAtlasCount || value.optionalInDevelopment !== true || width !== 1536 || height !== 384)) {
            fail('INVALID_MANIFEST', path, 'The Beginner Idle sheet must be a 1536 × 384 optional development atlas')
          }
          if (
            (entry.attachedAppearance || entry.weaponAppearance) &&
            (i < productionAtlasCount || value.optionalInDevelopment !== true || entry.type !== 'player')
          ) {
            fail('INVALID_MANIFEST', path, 'Static appearance must use an optional development player atlas')
          }
          unique(ids, entry.id, path)
          return entry
        })
        .sort((a, b) => compare(a.id, b.id))
      for (const raw of spriteDefinitions) {
        const sprite = record(raw, path)
        if (sprite.poseClothing !== undefined) {
          const index = sprites.findIndex(({ id }) => id === sprite.id)
          const torso = sprites[index]
          if (i < productionAtlasCount || value.optionalInDevelopment !== true || torso?.type !== 'player') {
            fail('INVALID_MANIFEST', path, 'Pose clothing requires an optional development player atlas')
          }
          sprites[index] = {
            ...torso,
            poseClothing: readPoseClothing(sprite.poseClothing, `${path}.poseClothing`, sprites, width, height, torso.id),
          }
        }
        if (sprite.modularIdlePose === undefined) continue
        const index = sprites.findIndex(({ id }) => id === visualIds.beginnerModular)
        const head = sprites[index]
        if (i < productionAtlasCount || value.optionalInDevelopment !== true || sprite.id !== visualIds.beginnerModular || !head) {
          fail('INVALID_MANIFEST', path, 'The modular pose requires its optional development atlas')
        }
        sprites[index] = {
          ...head,
          modularIdlePose: readModularIdlePose(sprite.modularIdlePose, `${path}.modularIdlePose`, sprites, width, height),
        }
      }
      const output = `game-assets/${id}.${value.sha256.slice(0, 16)}.png`
      if (value.beginnerV2 !== undefined) {
        if (i < productionAtlasCount || value.optionalInDevelopment !== true || id !== 'beginner-v2-atlas') {
          fail('INVALID_MANIFEST', path, 'Beginner V2 requires its optional development atlas')
        }
        beginnerV2 = readBeginnerV2(value.beginnerV2, `${path}.beginnerV2`, sprites, width, height)
      }
      if (value.attackPose !== undefined) {
        if (i < productionAtlasCount || value.optionalInDevelopment !== true || id !== 'beginner-one-hand-slash-02-atlas') {
          fail('INVALID_MANIFEST', path, 'Beginner Attack requires its optional development atlas')
        }
        beginnerAttack = readBeginnerAttack(value.attackPose, `${path}.attackPose`, sprites, width, height)
      }
      if (value.staffCastPose !== undefined) {
        if (i < productionAtlasCount || value.optionalInDevelopment !== true || id !== 'beginner-staff-cast-01-atlas') {
          fail('INVALID_MANIFEST', path, 'Staff Cast requires its optional development atlas')
        }
        staffCast = readStaffCast(value.staffCastPose, `${path}.staffCastPose`, sprites, width, height)
      }
      const bytes = readLocalFile(root, source)
      if (bytes) {
        validatePng(bytes, width, height, source)
        if (digest(bytes) !== value.sha256) fail('DIGEST_MISMATCH', source, 'Bytes do not match the reviewed manifest')
      } else if (!development || value.optionalInDevelopment !== true) {
        fail('MISSING_FILE', source, 'Missing atlas PNG')
      }
      return { atlas: { id, width, height, output, sprites }, bytes, credit }
    })
    .sort((a, b) => compare(a.atlas.id, b.atlas.id))
  const catalog: AssetCatalog = {
    schemaVersion: 1,
    atlases: entries.map(({ atlas }) => atlas),
    ...(beginnerAttack && { beginnerAttack }),
    ...(beginnerV2 && { beginnerV2 }),
    ...(staffCast && { staffCast }),
  }
  validateCoverage(catalog.atlases, staffCast)
  for (const { atlas, bytes } of entries) {
    if (bytes) files.set(atlas.output, bytes)
  }
  const credits = entries.map(({ atlas, credit }) => `[${atlas.id}] ${atlas.sprites.map(({ id }) => id).join(', ')}\n${credit}`)
  const standalone: Partial<Record<'hudImages' | 'effectImages', Record<string, TextureImageAsset>>> = {}
  for (const group of ['hudImages', 'effectImages'] as const) {
    const definitions = manifest[group] === undefined ? [] : list(manifest[group], group)
    if (!definitions.length) continue
    const images: Record<string, TextureImageAsset> = {}
    standalone[group] = images
    for (const [index, raw] of definitions.entries()) {
      const path = `${group}[${index}]`
      const image = record(raw, path)
      const id = assetId(image.id, `${path}.id`)
      unique(ids, id, path)
      const source = localPath(image.source, `${path}.source`)
      if (!source.startsWith('images/') || !source.endsWith('.png')) fail('INVALID_PATH', path, 'Expected images/*.png')
      unique(sources, source, path)
      const width = integer(image.width, `${path}.width`, 1, maxDimension)
      const height = integer(image.height, `${path}.height`, 1, maxDimension)
      const bytes = requiredFile(root, source)
      validatePng(bytes, width, height, source)
      const sha256 = digest(bytes)
      if (sha256 !== image.sha256) fail('DIGEST_MISMATCH', source, 'Bytes do not match the reviewed manifest')
      const credit = readRights(image.rights, root, `${path}.rights`)
      const output = `game-assets/${id}.${sha256.slice(0, 16)}.png`
      files.set(output, bytes)
      images[id] = { id, width, height, output }
      credits.push(`[${id}]\n${credit}`)
    }
  }
  files.set(attributionPath, Buffer.from(credits.join('\n\n') + '\n'))
  return { catalog: { ...catalog, ...standalone }, files }
}

function digest(data: Buffer) {
  return createHash('sha256').update(data).digest('hex')
}

export function addExperimentalParallax(
  assets: ReturnType<typeof buildAssetCatalog>,
  input: unknown,
  sourceRoot: string,
  rightsRoot: string,
  allowMissing: boolean
) {
  const manifest = record(input, 'experimental parallax manifest')
  if (manifest.schemaVersion !== 1) fail('INVALID_MANIFEST', 'schemaVersion', 'Expected schema version 1')
  const ids = new Set(assets.catalog.atlases.flatMap((atlas) => [atlas.id, ...atlas.sprites.map(({ id }) => id)]))
  const sources = new Set<string>()
  const credits: string[] = []
  const images: TextureImageAsset[] = []
  const credit = readRights(manifest.rights, rightsRoot, 'rights')
  for (const [index, raw] of list(manifest.images, 'images').entries()) {
    const path = `images[${index}]`
    const value = record(raw, path)
    const id = assetId(value.id, `${path}.id`)
    unique(ids, id, path)
    const source = localPath(value.source, `${path}.source`)
    const jpeg = source.endsWith('.jpg')
    if (!jpeg && !source.endsWith('.png')) fail('INVALID_PATH', path, 'Expected PNG or JPEG')
    unique(sources, source, path)
    if (typeof value.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.sha256)) fail('INVALID_MANIFEST', path, 'Expected SHA-256')
    const width = integer(value.width, `${path}.width`, 1, 4096)
    const height = integer(value.height, `${path}.height`, 1, 4096)
    const bytes = readLocalFile(sourceRoot, source)
    if (!bytes) {
      if (!allowMissing) fail('MISSING_FILE', source, 'Missing parallax image')
      continue
    }
    if (jpeg) {
      const sof = bytes.indexOf(Buffer.from([0xff, 0xc0]))
      if (
        sof < 2 ||
        sof + 9 > bytes.length ||
        bytes.readUInt16BE(0) !== 0xffd8 ||
        bytes.readUInt16BE(sof + 5) !== height ||
        bytes.readUInt16BE(sof + 7) !== width
      )
        fail('INVALID_MANIFEST', path, 'Expected baseline JPEG with declared dimensions')
    } else validatePng(bytes, width, height, source)
    if (digest(bytes) !== value.sha256) fail('DIGEST_MISMATCH', source, 'Bytes do not match the reviewed manifest')
    const output = `game-assets/${id}.${value.sha256.slice(0, 16)}.${jpeg ? 'jpg' : 'png'}`
    assets.files.set(output, bytes)
    images.push({ id, width, height, output })
    credits.push(`[${id}]\n${value.rights ? readRights(value.rights, rightsRoot, path + '.rights') : credit}`)
  }
  if (credits.length) {
    assets.files.set(attributionPath, Buffer.from(`${assets.files.get(attributionPath)?.toString() ?? ''}\n${credits.join('\n\n')}\n`))
  }
  return { catalog: { ...assets.catalog, experimentalParallax: images }, files: assets.files }
}

export function validateTiledAssetReferences(mapsRoot: string, mapFiles: readonly string[], assets: ReturnType<typeof buildAssetCatalog>) {
  const tiles = assets.catalog.atlases.filter(({ sprites }) => sprites.some(({ type }) => type === 'tile'))
  for (const file of mapFiles) {
    const map = record(readJson(requiredFile(mapsRoot, file), file), file)
    if (!Array.isArray(map.tilesets)) fail('INVALID_REFERENCE', file, 'Expected Tiled tileset references')
    for (const input of map.tilesets) {
      const path = localPath(record(input, file).source, file)
      if (!/\.(tsj|json)$/.test(path)) fail('INVALID_REFERENCE', file, 'Expected an external Tiled JSON tileset')
      const source = dirname(file) === '.' ? path : `${dirname(file).replaceAll('\\', '/')}/${path}`
      const tileset = record(readJson(requiredFile(mapsRoot, source), source), source)
      const image = localPath(tileset.image, source)
      const directory = dirname(source).replaceAll('\\', '/')
      const bytes = requiredFile(mapsRoot, directory === '.' ? image : `${directory}/${image}`)
      const approved = tiles.find(({ output }) => assets.files.get(output)?.equals(bytes))
      if (!approved) fail('INVALID_REFERENCE', source, `Unregistered Tiled image "${image}"`)
      if (tileset.imagewidth !== approved.width || tileset.imageheight !== approved.height) {
        fail('INVALID_DIMENSIONS', source, 'Tiled image dimensions disagree with the approved atlas')
      }
    }
  }
}
