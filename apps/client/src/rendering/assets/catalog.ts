export const beginnerStates = ['idle', 'run', 'jump', 'fall', 'attack', 'hurt', 'death'] as const
export const visualIds = {
  beginnerStatic: 'beginner-static',
  beginnerBaseBody: 'beginner-base-body',
  beginnerIdle: 'beginner-base-body-idle',
  beginnerModular: 'beginner-modular-head',
  guide: 'village-guide',
  trailTile: 'village-trail-tile',
  loot: 'loot-pouch',
  monsters: { slime: 'slime', mushroom: 'mushroom', bat: 'bat' },
} as const

export interface AtlasFrame {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface SpriteClip {
  readonly frames: readonly AtlasFrame[]
  readonly ticksPerFrame: number
  readonly loop: boolean
}

export const idleAttachmentIds = ['head', 'face', 'torso', 'mainHand', 'offHand', 'foot', 'nearSole', 'farSole'] as const

export const paperDollSlots = [
  'accessoryBack',
  'backHair',
  'weaponBack',
  'baseBody',
  'lowerClothing',
  'shoes',
  'upperClothing',
  'face',
  'frontHair',
  'upperClothingFront',
  'weaponFront',
  'bodyForeground',
  'accessoryFront',
] as const

export type PaperDollSlot = (typeof paperDollSlots)[number]

export const modularBodySlots = ['head', 'torso', 'farArm', 'nearArm', 'farLeg', 'nearLeg'] as const
export const poseClothingSlots = ['upperClothing', 'farSleeve', 'nearSleeve'] as const
export const modularGroupSlots: ReadonlySet<PaperDollSlot | ModularBodySlot | PoseClothingSlot> = new Set([
  ...modularBodySlots,
  ...poseClothingSlots,
])
export type ModularBodySlot = (typeof modularBodySlots)[number]
export type PoseClothingSlot = (typeof poseClothingSlots)[number]
export type ModularDrawSlot = PaperDollSlot | ModularBodySlot | PoseClothingSlot

export interface PoseSpriteLayer {
  readonly kind: 'pose'
  readonly spriteId: string
  readonly offsetPx: { readonly x: number; readonly y: number }
}

export interface ModularBodyFrame {
  readonly boundsPx?: AtlasFrame
  readonly drawOrder: readonly ModularDrawSlot[]
  readonly layers: Readonly<Record<Exclude<ModularBodySlot, 'farArm'>, PoseSpriteLayer> & { farArm: PoseSpriteLayer | null }>
}

export interface BeginnerV2Pose {
  readonly pivotPx: PixelPoint
  readonly heightPx: number
  readonly body: ModularBodyFrame
  readonly hair: {
    readonly appearanceId: string
    readonly label: string
    readonly layers: Readonly<Record<'backHair' | 'frontHair', PoseSpriteLayer>>
  }
  readonly face: {
    readonly appearanceId: string
    readonly label: string
    readonly layer: PoseSpriteLayer
  }
}

export interface PoseClothing {
  readonly appearanceId: string
  readonly label: string
  readonly frames: ReadonlyArray<Readonly<Record<PoseClothingSlot, PoseSpriteLayer | null>>>
  readonly fitting?: ClothingFitting
}

export const clothingOffsetLimit = 24
export const clothingScaleRange = [0.75, 1.25] as const

export interface ClothingFitting {
  readonly boundsPx: AtlasFrame
  readonly originPx: { readonly x: number; readonly y: number }
  readonly defaultCalibration: AppearanceCalibration
}

export interface ModularIdlePose {
  readonly boundsPx: AtlasFrame
  readonly frames: readonly ModularBodyFrame[]
  readonly clothing?: PoseClothing
}

export interface IdleAttachment {
  readonly x: number
  readonly y: number
  readonly rotationDeg: number
}

export interface BeginnerIdlePose {
  readonly pivotPx: { readonly x: number; readonly y: number }
  readonly worldUnitsPerPixel: number
  readonly ticksPerFrame: number
  readonly frames: ReadonlyArray<{
    readonly offsetPx: { readonly x: number; readonly y: number }
    readonly drawOrder: readonly PaperDollSlot[]
    readonly attachments: Readonly<Record<(typeof idleAttachmentIds)[number], IdleAttachment>>
  }>
}

export interface BeginnerAttackPose {
  readonly index: number
  readonly durationTicks: number
  readonly baseSpriteId: string
  readonly sourceSpriteId: string
  readonly full: BeginnerIdlePose['frames'][number]
  readonly source: BeginnerIdlePose['frames'][number]
  readonly modular: ModularBodyFrame
  readonly weaponCalibration: WeaponCalibration & { readonly lengthWorldUnits: number; readonly slot: WeaponSlot }
}

export interface StaffCastFrame {
  readonly index: number
  readonly name: string
  readonly body: PoseSpriteLayer
  readonly reference: PoseSpriteLayer
  readonly modular: ModularBodyFrame
  readonly bodyBoundsPx: AtlasFrame
  readonly mainHand: IdleAttachment
  readonly slot: 'weaponBack'
}

export interface StaffCastClip {
  readonly weaponAppearanceId: string
  readonly sourceFps: number
  readonly durationsTicks: readonly [number, number, number]
  readonly frames: readonly [StaffCastFrame, StaffCastFrame, StaffCastFrame]
}

export interface SpriteAsset {
  readonly id: string
  readonly type: 'player' | 'monster' | 'tile' | 'npc' | 'loot' | 'effect'
  readonly renderWidth: number
  readonly renderHeight: number
  readonly clips: Readonly<Record<string, SpriteClip>>
  readonly idlePose?: BeginnerIdlePose
  readonly modularIdlePose?: ModularIdlePose
  readonly poseClothing?: PoseClothing
  readonly attachedAppearance?: AttachedAppearanceAsset
  readonly weaponAppearance?: WeaponAppearanceAsset
}

export const appearanceSlots = ['face', 'backHair', 'frontHair'] as const
export type AppearanceSlot = (typeof appearanceSlots)[number]

export interface AttachedAppearanceAsset {
  readonly appearanceId: string
  readonly label: string
  readonly slot: AppearanceSlot
  readonly attachment: (typeof idleAttachmentIds)[number]
  readonly defaultCalibration: AppearanceCalibration
  readonly originPx: { readonly x: number; readonly y: number }
  readonly offsetPx: { readonly x: number; readonly y: number }
}

export interface AppearanceCalibration {
  readonly xPx: number
  readonly yPx: number
  readonly scale: number
}

export const weaponSlots = ['weaponBack', 'weaponFront'] as const
export type WeaponSlot = (typeof weaponSlots)[number]
export const weaponOffsetLimit = 32
export const weaponScaleRange = [0.5, 1.5] as const
export const beginnerWorldUnitsPerPixel = 0.3125

export interface WeaponCalibration extends AppearanceCalibration {
  readonly rotationDeg: number
}

interface WeaponAppearanceBase {
  readonly appearanceId: string
  readonly label: string
  readonly attachment: 'mainHand'
  readonly defaultSlot: WeaponSlot
  readonly lengthWorldUnits: number
  readonly defaultLengthWorldUnits: number
  readonly nativeAxisDeg: number
  readonly defaultCalibration: WeaponCalibration
}

export interface PixelPoint {
  readonly x: number
  readonly y: number
}

export interface StaffWeaponAnchors {
  readonly nativeAxis: '+X'
  readonly bottomPx: PixelPoint
  readonly gripPx: PixelPoint
  readonly castOriginPx: PixelPoint
  readonly silhouettePx: readonly PixelPoint[]
}

export type WeaponAppearanceAsset = WeaponAppearanceBase &
  ({ readonly originPx: PixelPoint; readonly bladeTipPx: PixelPoint; readonly staff?: never } | { readonly staff: StaffWeaponAnchors })

export interface TextureImageAsset {
  readonly id: string
  readonly width: number
  readonly height: number
  readonly output: string
}

export interface AssetAtlas extends TextureImageAsset {
  readonly sprites: readonly SpriteAsset[]
}

export interface AssetCatalog {
  readonly schemaVersion: 1
  readonly atlases: readonly AssetAtlas[]
  readonly effectImages?: Readonly<Record<string, TextureImageAsset>>
  readonly hudImages?: Readonly<Record<string, TextureImageAsset>>
  readonly beginnerAttack?: readonly BeginnerAttackPose[]
  readonly beginnerV2?: BeginnerV2Pose
  readonly staffCast?: StaffCastClip
  readonly experimentalParallax?: readonly TextureImageAsset[]
}

export function indexSprites(catalog: AssetCatalog) {
  return new Map(catalog.atlases.flatMap((atlas) => atlas.sprites.map((sprite) => [sprite.id, { atlas, sprite }] as const)))
}

export function resolveFrame(clip: SpriteClip, elapsedTicks: number) {
  const elapsedFrames = Math.floor(Math.max(0, elapsedTicks) / clip.ticksPerFrame)
  return clip.frames[clip.loop ? elapsedFrames % clip.frames.length : Math.min(elapsedFrames, clip.frames.length - 1)]
}
