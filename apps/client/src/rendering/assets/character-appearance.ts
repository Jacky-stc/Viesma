import {
  beginnerWorldUnitsPerPixel,
  type AppearanceCalibration,
  type AppearanceSlot,
  type AssetCatalog,
  type AttachedAppearanceAsset,
  type PoseClothing,
  type StaffWeaponAnchors,
  type WeaponAppearanceAsset,
  type WeaponCalibration,
  type WeaponSlot,
} from './catalog'
import type { PaperDollLayers } from './paper-doll-view'

export interface CharacterAppearance {
  readonly hairId: string | null
  readonly faceId: string | null
}

export interface AppearanceOverrides {
  readonly hidden: ReadonlySet<string>
  readonly calibrations: ReadonlyMap<string, AppearanceCalibration>
}

type AppearancePart = AttachedAppearanceAsset & { readonly spriteId: string }
type AppearanceParts = Readonly<Partial<Record<AppearanceSlot, AppearancePart>>>
export type WeaponPart = WeaponAppearanceAsset & { readonly spriteId: string }

export interface WeaponPreviewSelection {
  readonly id: string | null
  readonly visible: boolean
  readonly slot: WeaponSlot | null
  readonly lengthWorldUnits: number | null
  readonly calibration: WeaponCalibration | null
}

export const defaultAppearance: CharacterAppearance = { hairId: 'red-01', faceId: 'face-01' }

export function createAppearanceCatalog(catalog: AssetCatalog) {
  const hair = new Map<string, { label: string; parts: Partial<Record<AppearanceSlot, AppearancePart>> }>()
  const face = new Map<string, AppearancePart>()
  const clothing = new Map<string, PoseClothing>()
  const weapons = new Map<string, WeaponPart>()
  const staffs = new Map<string, WeaponPart & { readonly staff: StaffWeaponAnchors }>()
  for (const atlas of catalog.atlases) {
    for (const { id: spriteId, attachedAppearance, modularIdlePose, poseClothing, weaponAppearance } of atlas.sprites) {
      const garment = poseClothing ?? modularIdlePose?.clothing
      if (garment) clothing.set(garment.appearanceId, garment)
      if (weaponAppearance?.staff) {
        staffs.set(weaponAppearance.appearanceId, { ...weaponAppearance, staff: weaponAppearance.staff, spriteId })
      } else if (weaponAppearance) weapons.set(weaponAppearance.appearanceId, { ...weaponAppearance, spriteId })
      if (!attachedAppearance) continue
      const part = { ...attachedAppearance, spriteId }
      const { appearanceId, label, slot } = part
      if (slot === 'face') {
        face.set(appearanceId, part)
      } else {
        let style = hair.get(appearanceId)
        if (!style) {
          style = { label, parts: {} }
          hair.set(appearanceId, style)
        }
        style.parts[slot] = part
      }
    }
  }
  return {
    hair,
    face,
    clothing,
    weapons,
    selectWeapon(id: string | null) {
      return id === null ? undefined : weapons.get(id)
    },
    selectStaff(id: string) {
      return staffs.get(id)
    },
    selectClothing(id: string | null) {
      return id === null ? undefined : clothing.get(id)
    },
    select({ hairId, faceId }: CharacterAppearance): AppearanceParts {
      const hairParts = hairId === null ? undefined : hair.get(hairId)?.parts
      const facePart = faceId === null ? undefined : face.get(faceId)
      return { ...hairParts, ...(facePart && { face: facePart }) }
    },
  }
}

export function resolveWeaponLayers(
  part: WeaponPart | undefined,
  selection: Omit<WeaponPreviewSelection, 'id'>,
  anchors?: Pick<StaffWeaponAnchors, 'gripPx' | 'castOriginPx'>
): PaperDollLayers {
  if (!part || (!selection.visible && !part.staff)) return {}
  const slot = selection.slot ?? part.defaultSlot
  const calibration = (part.staff ? undefined : selection.calibration) ?? part.defaultCalibration
  const lengthFactor = (selection.lengthWorldUnits ?? part.defaultLengthWorldUnits) / part.lengthWorldUnits
  return {
    weaponBack: null,
    weaponFront: null,
    [slot]: {
      kind: 'attached',
      spriteId: part.spriteId,
      attachment: part.attachment,
      originPx: part.staff ? (anchors?.gripPx ?? part.staff.gripPx) : part.originPx,
      calibration: { ...calibration, scale: calibration.scale * lengthFactor },
      weapon: part.staff
        ? {
            rotationAdjustmentDeg: 0,
            staff: {
              ...part.staff,
              ...anchors,
              lengthWorldUnits: selection.lengthWorldUnits ?? part.defaultLengthWorldUnits,
              nativeLengthPx: part.lengthWorldUnits / beginnerWorldUnitsPerPixel,
              visible: selection.visible,
            },
          }
        : { bladeTipPx: part.bladeTipPx, rotationAdjustmentDeg: calibration.rotationDeg - part.nativeAxisDeg },
    },
  }
}

export function resolveAppearanceLayers(parts: AppearanceParts, overrides?: AppearanceOverrides): PaperDollLayers {
  return Object.fromEntries(
    Object.values(parts)
      .filter(({ spriteId }) => !overrides?.hidden.has(spriteId))
      .map(
        (part) =>
          [
            part.slot,
            {
              kind: 'attached',
              spriteId: part.spriteId,
              attachment: part.attachment,
              originPx: part.originPx,
              calibration: overrides?.calibrations.get(part.spriteId) ?? part.defaultCalibration,
            },
          ] as const
      )
  )
}
