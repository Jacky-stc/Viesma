import { initialPlayerAttackBalance } from '@viesma/game-data'
import { paperDollSlots, visualIds, type AppearanceCalibration, type PaperDollSlot } from './assets/catalog'
import {
  defaultAppearance,
  type AppearanceOverrides,
  type CharacterAppearance,
  type WeaponPreviewSelection,
} from './assets/character-appearance'
import type { PaperDollLayers } from './assets/paper-doll-view'
import type { PlayerVisualFrame } from './player-view'
import { defaultStaffCastPreview, type StaffCastPreviewOptions } from './staff-cast-preview'

export const characterPreviewHeights = [48, 56, 64, 72, 80, 90] as const
export const beginnerV2PreviewHeights = [80, 100, 120, 150, 180] as const
export const idlePreviewFrames = [0, 1, 2, 3] as const
export const idlePreviewSpeeds = [0.5, 1, 2] as const
export const weaponPreviewLengths = [36, 48, 64] as const
export const attackPreviewFrames = [0, 1, 2] as const
const { windupTicks, activeTicks, recoveryTicks } = initialPlayerAttackBalance
// Keep the strike pose visible for the first two recovery ticks.
const strikePoseRecoveryTicks = 2
export const attackTimings = {
  A: [windupTicks, activeTicks, recoveryTicks],
  B: [windupTicks, activeTicks + strikePoseRecoveryTicks, recoveryTicks - strikePoseRecoveryTicks],
} as const
type AttackFrameIndex = (typeof attackPreviewFrames)[number]
export type WeaponFit = Pick<WeaponPreviewSelection, 'slot' | 'lengthWorldUnits' | 'calibration'>
type PreviewHeight = (typeof characterPreviewHeights)[number] | (typeof beginnerV2PreviewHeights)[number]

export const characterPreviewModes = {
  'base-body': { defaultHeight: 80, spriteId: visualIds.beginnerBaseBody, sourceFacing: 'left' },
  'animated-base-body': { defaultHeight: 80, spriteId: visualIds.beginnerIdle, sourceFacing: 'left' },
  'paper-doll': { defaultHeight: 80, spriteId: visualIds.beginnerIdle, sourceFacing: 'left' },
  'character-master': { defaultHeight: 64, spriteId: visualIds.beginnerStatic, sourceFacing: 'left' },
  'modular-v2': { defaultHeight: 180, spriteId: undefined, sourceFacing: 'right' },
} as const satisfies Record<
  string,
  { readonly defaultHeight: PreviewHeight; readonly spriteId: string | undefined; readonly sourceFacing: PlayerVisualFrame['facing'] }
>

export type CharacterPreviewMode = keyof typeof characterPreviewModes

export interface CharacterPreviewOptions {
  readonly height: PreviewHeight
  readonly mode: CharacterPreviewMode
  readonly showCollision: boolean
  readonly showFootAnchor: boolean
  readonly showDiagnosticLayers: boolean
  readonly modularBody: boolean
  readonly showV2Hair: boolean
  readonly showV2Face: boolean
  readonly pose: 'idle' | 'attack' | 'staff-cast'
  readonly attackBody: 'source' | 'full' | 'modular'
  readonly clothingId: string | null
  readonly clothingCalibrations: ReadonlyMap<string, AppearanceCalibration>
  readonly appearance: CharacterAppearance
  readonly appearanceOverrides: AppearanceOverrides
  readonly weapon: WeaponPreviewSelection & { readonly showGrip: boolean; readonly showBladeAxis: boolean }
  readonly attack: {
    readonly playback: 'gameplay' | 'still' | 'loop' | 'once'
    readonly serial: number
    readonly frame: AttackFrameIndex
    readonly speed: (typeof idlePreviewSpeeds)[number]
    readonly durations: readonly [number, number, number]
    readonly weapon: ReadonlyMap<number, WeaponFit>
  }
  readonly staffCast: StaffCastPreviewOptions
  readonly showLayerOrder: boolean
  readonly facing: PlayerVisualFrame['facing'] | 'gameplay'
  readonly idle: {
    readonly playing: boolean
    readonly frame: (typeof idlePreviewFrames)[number] | null
    readonly speed: (typeof idlePreviewSpeeds)[number]
    readonly showAttachments: boolean
  }
}

export interface CharacterPreviewRef {
  readonly current: CharacterPreviewOptions
  readonly onStaffCastPlayingChange?: (playing: boolean) => void
}

export const defaultCharacterPreview: CharacterPreviewOptions = {
  mode: 'base-body',
  height: characterPreviewModes['base-body'].defaultHeight,
  showCollision: false,
  showFootAnchor: false,
  showDiagnosticLayers: false,
  modularBody: false,
  showV2Hair: true,
  showV2Face: true,
  pose: 'idle',
  attackBody: 'modular',
  clothingId: null,
  clothingCalibrations: new Map(),
  appearance: defaultAppearance,
  appearanceOverrides: { hidden: new Set(), calibrations: new Map() },
  weapon: { id: null, visible: true, slot: null, lengthWorldUnits: null, calibration: null, showGrip: false, showBladeAxis: false },
  attack: { playback: 'gameplay', serial: 0, frame: 0, speed: 1, durations: attackTimings.B, weapon: new Map() },
  staffCast: defaultStaffCastPreview,
  showLayerOrder: false,
  facing: 'gameplay',
  idle: { playing: true, frame: null, speed: 0.5, showAttachments: false },
}

export const defaultGameplayCharacter: CharacterPreviewOptions = {
  ...defaultCharacterPreview,
  mode: 'paper-doll',
  height: characterPreviewModes['paper-doll'].defaultHeight,
  modularBody: true,
}

export const diagnosticSpriteId = 'beginner-diagnostic-back'

export function attackFrameAt(elapsedTicks: number, durations: readonly [number, number, number], loop: boolean): AttackFrameIndex {
  const total = durations[0] + durations[1] + durations[2]
  // 插值的浮點誤差可能將整數 tick 放在切幀邊界前。
  const time = Math.max(elapsedTicks + 1e-9, 0)
  const tick = loop ? time % total : time
  return tick < durations[0] ? 0 : tick < durations[0] + durations[1] ? 1 : 2
}

function createDiagnostics(): ReadonlyArray<{ readonly order: readonly PaperDollSlot[]; readonly layers: PaperDollLayers }> {
  const backHair = { kind: 'attached', spriteId: diagnosticSpriteId, attachment: 'head', originPx: { x: 21, y: 31 } } as const
  const face = { kind: 'attached', spriteId: 'beginner-diagnostic-face', attachment: 'face', originPx: { x: 15, y: 9 } } as const
  const frontHair = { kind: 'attached', spriteId: 'beginner-diagnostic-front', attachment: 'head', originPx: { x: 55, y: 52 } } as const
  const layers: PaperDollLayers = { backHair, face, frontHair }
  return [
    { order: paperDollSlots, layers },
    { order: paperDollSlots, layers },
    { order: ['backHair', 'baseBody', 'frontHair', 'face'], layers },
    { order: paperDollSlots, layers: { backHair, face, frontHair: null } },
  ]
}

export const paperDollDiagnostics = import.meta.env.DEV ? createDiagnostics() : []
