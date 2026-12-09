import { initialFireBurstBalance } from '@viesma/game-data'
import type { BeginnerIdlePose, IdleAttachment, ModularIdlePose, PixelPoint, StaffCastClip, StaffWeaponAnchors } from './assets/catalog'
import { resolveWeaponLayers, type WeaponPart } from './assets/character-appearance'
import type { PaperDollLayers, PaperDollPoseFrame } from './assets/paper-doll-view'

export const staffFrames = [0, 1, 2] as const
const { windupTicks, activeTicks, recoveryTicks } = initialFireBurstBalance
export const staffCandidateTiming = [windupTicks, activeTicks, recoveryTicks] as const
export type StaffFrameIndex = (typeof staffFrames)[number]

export interface StaffCastPreviewOptions {
  readonly lengthWorldUnits: number | null
  readonly gripPx: PixelPoint | null
  readonly castOriginPx: PixelPoint | null
  readonly frames: Readonly<Partial<Record<StaffFrameIndex, IdleAttachment>>>
  readonly frame: StaffFrameIndex | 'idle'
  readonly timing: 'source' | 'candidate'
  readonly body: 'pxo' | 'png'
  readonly playRequest: { readonly timing: StaffCastPreviewOptions['timing'] } | null
  readonly showStaff: boolean
  readonly showAnchors: boolean
}

export const defaultStaffCastPreview: StaffCastPreviewOptions = {
  lengthWorldUnits: null,
  gripPx: null,
  castOriginPx: null,
  frames: {},
  frame: 'idle',
  timing: 'source',
  body: 'pxo',
  playRequest: null,
  showStaff: true,
  showAnchors: true,
}

export function staffCalibration(
  clip: StaffCastClip,
  staff: StaffWeaponAnchors,
  defaultLengthWorldUnits: number,
  options: StaffCastPreviewOptions
) {
  function calibratedFrame(index: StaffFrameIndex) {
    const { mainHand, slot } = clip.frames[index]
    return { index, mainHand: options.frames[index] ?? mainHand, slot }
  }
  return {
    weaponAppearanceId: clip.weaponAppearanceId,
    lengthWorldUnits: options.lengthWorldUnits ?? defaultLengthWorldUnits,
    gripPx: options.gripPx ?? staff.gripPx,
    castOriginPx: options.castOriginPx ?? staff.castOriginPx,
    frames: [calibratedFrame(0), calibratedFrame(1), calibratedFrame(2)] as const,
  }
}

export function bindStaffFrames(
  clip: StaffCastClip,
  weapon: WeaponPart & { readonly staff: StaffWeaponAnchors },
  idlePose: BeginnerIdlePose,
  modularPose: ModularIdlePose | undefined,
  options: StaffCastPreviewOptions,
  appearance: PaperDollLayers | undefined
) {
  const { lengthWorldUnits, gripPx, castOriginPx, frames } = staffCalibration(clip, weapon.staff, weapon.defaultLengthWorldUnits, options)
  const layers = {
    ...appearance,
    ...resolveWeaponLayers(
      weapon,
      { lengthWorldUnits, slot: 'weaponBack', visible: options.showStaff, calibration: null },
      { gripPx, castOriginPx }
    ),
  }
  const idle = idlePose.frames.map(({ attachments, ...pose }) => ({
    ...pose,
    attachments: { ...attachments, mainHand: frames[2].mainHand },
  }))
  const idleHead = modularPose?.frames[0]?.layers.head.offsetPx
  const idleAttachments = idlePose.frames[0]?.attachments
  const cast = frames.map(({ index, mainHand }) => {
    const frame = clip.frames[index]
    const body = options.body === 'png' ? frame.reference : frame.body
    const { offsetPx: headOffset } = frame.modular.layers.head
    const placeOnHead = (anchor: IdleAttachment, origin: PixelPoint) => ({
      ...anchor,
      x: anchor.x + headOffset.x - origin.x,
      y: anchor.y + headOffset.y - origin.y,
    })
    const pose: PaperDollPoseFrame = {
      offsetPx: body.offsetPx,
      drawOrder: ['baseBody'],
      attachments: {
        mainHand,
        foot: { ...idlePose.pivotPx, rotationDeg: 0 },
        ...(idleHead &&
          idleAttachments && {
            head: placeOnHead(idleAttachments.head, idleHead),
            face: placeOnHead(idleAttachments.face, idleHead),
          }),
      },
    }
    return { frame, body, pose }
  })
  return { cast, idle, layers }
}
