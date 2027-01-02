import type { MapPoint, NormalizedMap } from '@viesma/game-data'
import type { PublicMonster } from '@viesma/protocol'
import { Container, Graphics, Sprite } from 'pixi.js'
import {
  attackFrameAt,
  attackTimings,
  characterPreviewModes,
  paperDollDiagnostics,
  type CharacterPreviewOptions,
} from '../character-preview'
import { facingScale, type PlayerVisualFrame } from '../player-view'
import { bindStaffFrames, defaultStaffCastPreview, staffCandidateTiming, type StaffCastPreviewOptions } from '../staff-cast-preview'
import { createBeginnerGraphics } from '../world-graphics'
import type { AtlasScope } from './atlas-scope'
import {
  modularBodySlots,
  visualIds,
  type AppearanceCalibration,
  type AtlasFrame,
  type BeginnerAttackPose,
  type BeginnerIdlePose,
  type BeginnerV2Pose,
  type ModularBodyFrame,
  type ModularIdlePose,
  type PoseClothing,
  type StaffCastClip,
  type StaffWeaponAnchors,
} from './catalog'
import type { WeaponPart } from './character-appearance'
import { createPaperDollView, type PaperDollLayers, type PaperDollPoseFrame } from './paper-doll-view'

interface BodySize {
  readonly width: number
  readonly height: number
}

interface CharacterAnimationState {
  id: PlayerVisualFrame['state'] | undefined
  frameIndex: number
  playbackRate: number
  elapsedTicks: number
  facing: PlayerVisualFrame['facing']
}

export interface MonsterVisualFrame {
  readonly position: PlayerVisualFrame['position']
  readonly facing: PlayerVisualFrame['facing']
  readonly visualTick: number
  readonly archetypeId: string
  readonly state: PublicMonster['state']
  readonly generation?: PublicMonster['generation']
}

const monsterVisualIds = new Map<string, string>(Object.entries(visualIds.monsters))
const v2NeutralPose: PaperDollPoseFrame = { offsetPx: { x: 0, y: 0 }, drawOrder: [], attachments: {} }

function drawSprite(sprite: Sprite, resolved: ReturnType<AtlasScope['resolve']>) {
  sprite.visible = resolved !== undefined
  if (resolved && sprite.texture !== resolved.texture) {
    sprite.texture = resolved.texture
    sprite.width = resolved.width
    sprite.height = resolved.height
  }
}

export function createBeginnerView(
  body: BodySize,
  characterAssets?: AtlasScope,
  idlePose?: BeginnerIdlePose,
  modularPose?: ModularIdlePose,
  attackPreview?: readonly BeginnerAttackPose[],
  staffPreview?: { readonly clip: StaffCastClip; readonly weapon: WeaponPart & { readonly staff: StaffWeaponAnchors } },
  v2Preview?: BeginnerV2Pose
) {
  const root = new Container()
  const fallback = createBeginnerGraphics(body.width, body.height)
  const sprite = new Sprite({ anchor: { x: 0.5, y: 1 }, visible: false })
  root.addChild(fallback.root, sprite)
  const v2FaceLayers = v2Preview && { face: v2Preview.face.layer }
  const v2StyledLayers = v2Preview && { ...v2Preview.hair.layers, ...v2FaceLayers }
  const animation: CharacterAnimationState = {
    id: undefined,
    frameIndex: 0,
    playbackRate: 1,
    elapsedTicks: 0,
    facing: 'left',
  }
  let startedAt = 0
  let collision: Graphics | undefined
  let footAnchor: Graphics | undefined
  let attachmentView: Graphics | undefined
  let attachmentPose: PaperDollPoseFrame | undefined
  let weaponGuide: Graphics | undefined
  let shownWeapon: ReturnType<typeof createPaperDollView>['weapon']
  let shownGrip = false
  let shownAxis = false
  let idleTick: number | undefined
  let paperDoll: ReturnType<typeof createPaperDollView> | undefined
  let preparedLayers: PaperDollLayers | undefined
  let neutralPose: BeginnerIdlePose['frames'][number] | undefined
  let checkedModular: ModularBodyFrame | undefined
  let modularRevision = -1
  let modularReady = false
  let preparedClothing: PoseClothing | undefined
  let showingAttack: number | undefined
  let showingV2 = false
  let previewPlayback: CharacterPreviewOptions['attack']['playback'] | undefined
  let previewSerial = -1
  let previewStarted = 0
  let staffOptions: StaffCastPreviewOptions | undefined
  let staffPoses: ReturnType<typeof bindStaffFrames> | undefined
  let staffAppearance: PaperDollLayers | undefined
  let staffPlayRequest: StaffCastPreviewOptions['playRequest'] = null
  let staffStarted: number | undefined
  let staffDurations: StaffCastClip['durationsTicks'] | undefined
  let staffDidImpact = false
  let showingStaff: { index: number | 'idle'; name: string; label: string; boundsPx: AtlasFrame | undefined } | undefined
  let staffGuide: Graphics | undefined
  let staffFlame: Sprite | undefined
  let guidedStaff: ReturnType<typeof createPaperDollView>['staff']
  let guidedBounds: AtlasFrame | undefined

  function cancelStaffCast(request = staffPlayRequest) {
    staffPlayRequest = request
    staffStarted = undefined
    staffDurations = undefined
  }

  return {
    root,
    cancelStaffCast,
    get staffCastPlaying() {
      return staffStarted !== undefined
    },
    get staffDiagnostics() {
      const doll = paperDoll
      if (!doll?.root.visible || !showingStaff) return undefined
      const { index, name, label } = showingStaff
      const mainHand = doll.attachments?.mainHand
      const staff = doll.staff
      const foot = doll.toWorld({ x: 0, y: 0 })
      const pose = { index, name, label, slot: 'weaponBack', mainHand, foot, flame: staffFlame?.visible === true }
      if (!staff) return { ...pose, castOrigin: undefined }
      const grip = doll.toWorld(staff.grip)
      const castOrigin = doll.toWorld(staff.castOrigin)
      const bottom = doll.toWorld(staff.bottom)
      const axisEnd = doll.toWorld(staff.axisEnd)
      const groundPenetration = Math.max(0, doll.toWorld(staff.lowest).y - foot.y)
      return {
        ...pose,
        grip,
        castOrigin,
        bottom,
        axisEnd,
        groundPenetration,
        lengthWorldUnits: staff.lengthWorldUnits,
        textureUid: staff.textureUid,
      }
    },
    get appearance() {
      const doll = paperDoll?.root.visible ? paperDoll : undefined
      const visibleSlots = doll?.order.split(' → ') ?? []
      return {
        renderState: animation.id,
        facing: animation.facing,
        pose: doll
          ? showingStaff
            ? showingStaff.index === 'idle'
              ? 'staff-idle'
              : 'staff-cast'
            : showingAttack !== undefined
              ? 'attack'
              : animation.id === 'idle' && !showingV2
                ? 'idle'
                : 'neutral'
          : sprite.visible
            ? 'single-sprite'
            : 'vector',
        frameIndex: doll ? (typeof showingStaff?.index === 'number' ? showingStaff.index : (showingAttack ?? animation.frameIndex)) : null,
        backHairVisible: visibleSlots.includes('backHair'),
        faceVisible: visibleSlots.includes('face'),
        frontHairVisible: visibleSlots.includes('frontHair'),
        order: doll?.order ?? null,
        attachments: doll?.attachments ?? null,
        ...(doll?.weapon && { weapon: doll.weapon }),
      }
    },
    get layerOrder() {
      if (paperDoll?.root.visible) {
        const pose = showingStaff
          ? `Staff ${showingStaff.label}`
          : showingAttack !== undefined
            ? `Attack F${showingAttack}`
            : animation.id === 'idle' && !showingV2
              ? `F${animation.frameIndex}`
              : 'Neutral'
        return `${pose} · ${paperDoll.order}`
      }
      return undefined
    },
    draw(
      frame: PlayerVisualFrame,
      preview?: CharacterPreviewOptions,
      facing = frame.facing,
      appearanceLayers?: PaperDollLayers,
      clothing?: PoseClothing,
      clothingCalibration?: AppearanceCalibration,
      attackLayers?: readonly PaperDollLayers[]
    ) {
      if (animation.id !== frame.state) {
        animation.id = frame.state
        startedAt = frame.visualTick
      }
      animation.facing = facing
      const mode = preview && characterPreviewModes[preview.mode]
      const v2 = import.meta.env.DEV && preview?.mode === 'modular-v2' ? v2Preview : undefined
      const usePaperDoll = preview?.mode === 'paper-doll'
      const playback = usePaperDoll && preview.pose === 'attack' && attackPreview ? preview.attack : undefined
      if (previewPlayback !== playback?.playback || previewSerial !== playback?.serial) {
        previewPlayback = playback?.playback
        previewSerial = playback?.serial ?? -1
        previewStarted = frame.visualTick
      }
      const attackIndex = !playback
        ? undefined
        : playback.playback === 'gameplay'
          ? frame.state === 'attack' && frame.attackKind !== 'fire-burst'
            ? attackFrameAt(frame.attackElapsedTicks ?? frame.visualTick - startedAt, attackTimings.B, false)
            : undefined
          : playback.playback === 'still'
            ? playback.frame
            : attackFrameAt((frame.visualTick - previewStarted) * playback.speed, playback.durations, playback.playback === 'loop')
      const attack = attackIndex === undefined ? undefined : attackPreview?.[attackIndex]
      const previewStaffOptions = usePaperDoll && preview.pose === 'staff-cast' && staffPreview ? preview.staffCast : undefined
      const castElapsed =
        usePaperDoll && !previewStaffOptions && !attack && frame.state === 'attack' && frame.attackKind === 'fire-burst'
          ? frame.attackElapsedTicks
          : undefined
      const nextStaffOptions = previewStaffOptions ?? (castElapsed !== undefined && staffPreview ? defaultStaffCastPreview : undefined)
      const nextStaffAppearance = nextStaffOptions ? appearanceLayers : undefined
      if (staffOptions !== nextStaffOptions || staffAppearance !== nextStaffAppearance) {
        if (nextStaffOptions && idlePose && staffPreview) {
          staffPoses = bindStaffFrames(staffPreview.clip, staffPreview.weapon, idlePose, modularPose, nextStaffOptions, nextStaffAppearance)
          characterAssets?.prepare(staffPreview.clip.frames[0].body.spriteId, true)
          characterAssets?.prepare('staff-flame-01', true)
          const idleBody = modularPose?.frames[0]?.layers.head.spriteId
          if (idleBody) characterAssets?.prepare(idleBody, true)
        } else staffPoses = undefined
        staffOptions = nextStaffOptions
        staffAppearance = nextStaffAppearance
      }
      let staffSelection = castElapsed === undefined ? staffOptions?.frame : attackFrameAt(castElapsed, staffCandidateTiming, false)
      let staffImpact = false
      if (previewStaffOptions && staffPreview) {
        if (staffStarted !== undefined && staffDurations) {
          const elapsed = frame.visualTick - staffStarted
          // Crossing F1 can be observed after that pose, including after the cast ends.
          if (!staffDidImpact && elapsed + 1e-9 >= staffDurations[0]) {
            staffDidImpact = true
            staffImpact = true
          }
          if (elapsed + 1e-9 < staffDurations[0] + staffDurations[1] + staffDurations[2]) {
            staffSelection = attackFrameAt(elapsed, staffDurations, false)
          } else {
            staffStarted = undefined
            staffDurations = undefined
          }
        }
        const request = previewStaffOptions.playRequest
        if (request !== staffPlayRequest) {
          // Record ignored requests too, so they cannot start after recovery.
          staffPlayRequest = request
          if (staffStarted === undefined) {
            staffDurations = request ? (request.timing === 'source' ? staffPreview.clip.durationsTicks : staffCandidateTiming) : undefined
            staffDidImpact = false
          }
        }
        if (
          staffDurations &&
          staffStarted === undefined &&
          characterAssets?.textureAt(staffPreview.clip.frames[0].body.spriteId, 'idle', 0)
        ) {
          staffStarted = frame.visualTick
          staffSelection = 0
        }
      } else if (staffDurations) {
        cancelStaffCast()
      }
      const staffIdle = staffSelection === 'idle'
      const staffPose = typeof staffSelection === 'number' ? staffPoses?.cast[staffSelection] : undefined
      const staffReference = Boolean(staffPose && staffOptions?.body === 'png')
      const showSource = attack && preview?.attackBody === 'source' && playback?.playback !== 'gameplay'
      const selectedLayers = staffOptions
        ? staffReference
          ? undefined
          : staffPoses?.layers
        : attack && attackIndex !== undefined
          ? attackLayers?.[attackIndex]
          : appearanceLayers
      if (usePaperDoll && (staffOptions || attack || !preview.showDiagnosticLayers) && selectedLayers !== preparedLayers) {
        preparedLayers = selectedLayers
        for (const layer of Object.values(selectedLayers ?? {})) {
          if (layer) characterAssets?.prepare(layer.spriteId, true)
        }
      }
      const animated = usePaperDoll || preview?.mode === 'animated-base-body'
      let idleTexture: ReturnType<AtlasScope['textureAt']>
      if (staffPose) {
        idleTick = undefined
      } else if (attack) {
        idleTick = undefined
        characterAssets?.prepare(attack.baseSpriteId, true)
      } else if (animated && idlePose && (staffIdle || animation.id === 'idle')) {
        const { speed, playing, frame: selected } = preview.idle
        const delta = Math.max(0, frame.visualTick - (idleTick ?? frame.visualTick))
        const { ticksPerFrame, frames } = idlePose
        animation.playbackRate = speed
        if (staffIdle && idleTick === undefined) animation.elapsedTicks = 0
        if (!staffIdle && selected !== null) animation.elapsedTicks = selected * ticksPerFrame
        else if (staffIdle || playing) {
          animation.elapsedTicks = (animation.elapsedTicks + delta * animation.playbackRate) % (frames.length * ticksPerFrame)
        }
        idleTick = frame.visualTick
        animation.frameIndex = Math.floor(animation.elapsedTicks / ticksPerFrame)
        idleTexture = characterAssets?.textureAt(visualIds.beginnerIdle, 'idle', animation.frameIndex)
      } else {
        idleTick = undefined
        animation.elapsedTicks = 0
        animation.frameIndex = 0
      }
      const staticId = animated ? visualIds.beginnerBaseBody : mode?.spriteId
      const x = frame.position.x + body.width / 2
      const y = frame.position.y + body.height
      const idleIndex = animation.frameIndex
      const idleFrame = idlePose?.frames[idleIndex]
      const poseIndex = staffPose || attack ? 0 : idleIndex
      const candidate =
        v2?.body ??
        (staffPose
          ? staffReference
            ? undefined
            : staffPose.frame.modular
          : attack
            ? preview?.attackBody === 'modular' || playback?.playback === 'gameplay'
              ? attack.modular
              : undefined
            : staffIdle || (usePaperDoll && preview.modularBody && !preview.showDiagnosticLayers)
              ? modularPose?.frames[idleIndex]
              : undefined)
      if (candidate && characterAssets) {
        characterAssets.prepare(candidate.layers.head.spriteId, true)
        if (checkedModular !== candidate || modularRevision !== characterAssets.revision) {
          checkedModular = candidate
          modularRevision = characterAssets.revision
          modularReady = modularBodySlots.every((slot) => {
            const layer = candidate.layers[slot]
            return layer === null || characterAssets.textureAt(layer.spriteId, 'idle', poseIndex)
          })
        }
      }
      const modularFrame = modularReady ? candidate : undefined
      const garment = v2 || staffPose ? undefined : clothing
      if (modularFrame && garment && preparedClothing !== garment) {
        preparedClothing = garment
        const part = garment.frames.flatMap((parts) => Object.values(parts)).find((layer) => layer !== null)
        if (part) characterAssets?.prepare(part.spriteId, true)
      }
      const idleScale = idlePose && preview ? idlePose.worldUnitsPerPixel * (staffOptions ? 1 : preview.height / 80) : 1
      const previewVisual = !idleTexture && staticId ? characterAssets?.resolve(staticId, 'idle', 0) : undefined
      const useNeutral = usePaperDoll && !attack && !staffOptions && animation.id !== 'idle'
      const staticTexture = useNeutral ? previewVisual?.texture : undefined
      const neutralFrame = idlePose?.frames[0]
      if (staticTexture && idlePose && neutralFrame) {
        // 單格素體與 Idle 第零幀共用同一張中性畫姿，裁切原點由原有腳底對齊方式換算。
        neutralPose ??= {
          ...neutralFrame,
          offsetPx: { x: idlePose.pivotPx.x - staticTexture.width / 2, y: idlePose.pivotPx.y - staticTexture.height },
        }
      }
      // 單格素體尚未可用時沿用同像素的 Idle 第零格，固定於中性畫姿。
      const neutralTexture = useNeutral ? (staticTexture ?? characterAssets?.textureAt(visualIds.beginnerIdle, 'idle', 0)) : undefined
      const dollTexture = staffPose
        ? characterAssets?.textureAt(staffPose.body.spriteId, 'idle', 0)
        : attack
          ? characterAssets?.textureAt(showSource ? attack.sourceSpriteId : attack.baseSpriteId, 'idle', 0)
          : usePaperDoll
            ? (idleTexture ?? neutralTexture)
            : undefined
      const dollPose = v2
        ? v2NeutralPose
        : (staffPose?.pose ??
          (staffIdle ? staffPoses?.idle[idleIndex] : undefined) ??
          (showSource ? attack.source : attack?.full) ??
          (idleTexture || modularFrame ? idleFrame : useNeutral ? (staticTexture ? neutralPose : neutralFrame) : undefined))
      const pivotPx = v2?.pivotPx ?? idlePose?.pivotPx
      showingAttack = attack && (dollTexture || modularFrame) ? attackIndex : undefined
      showingV2 = Boolean(v2 && modularFrame)
      showingStaff = undefined
      if (dollTexture || modularFrame) {
        if (staffPose) {
          const { index, name, bodyBoundsPx } = staffPose.frame
          showingStaff = {
            index,
            name,
            label: `F${index} ${name}${staffReference ? ' · PNG 原始對照' : ''}`,
            boundsPx: bodyBoundsPx,
          }
        } else if (staffIdle) {
          showingStaff = { index: 'idle', name: 'Idle', label: 'Idle 持杖', boundsPx: modularPose?.boundsPx }
        }
      }
      const mirror =
        facingScale[animation.facing] *
        facingScale[(modularFrame || dollTexture || idleTexture || previewVisual) && mode ? mode.sourceFacing : 'right']
      if ((dollTexture || modularFrame) && dollPose && pivotPx && preview && characterAssets) {
        fallback.root.visible = false
        sprite.visible = false
        if (!paperDoll) {
          paperDoll = createPaperDollView(characterAssets, pivotPx, modularPose?.boundsPx)
          root.addChildAt(paperDoll.root, 2)
        }
        const diagnostic = !attack && !staffOptions && preview.showDiagnosticLayers ? paperDollDiagnostics[idleIndex] : undefined
        let layers = !attack && !staffOptions && preview.showDiagnosticLayers ? diagnostic?.layers : selectedLayers
        if (v2) {
          layers = preview.showV2Hair ? v2.hair.layers : undefined
          if (preview.showV2Face) layers = preview.showV2Hair ? v2StyledLayers : v2FaceLayers
        }
        paperDoll.draw(
          dollPose,
          modularFrame || attack || staffOptions ? 'idle' : frame.state,
          poseIndex,
          modularFrame ? undefined : dollTexture,
          modularFrame?.drawOrder ?? ((idleTexture && diagnostic?.order) || dollPose.drawOrder),
          layers,
          x,
          y,
          v2 ? preview.height / v2.heightPx : idleScale,
          mirror,
          modularFrame,
          modularFrame && garment?.frames[idleIndex],
          modularFrame && garment?.fitting,
          modularFrame ? clothingCalibration : undefined,
          pivotPx
        )
      } else if (idleTexture && idlePose && idleFrame) {
        if (paperDoll) paperDoll.root.visible = false
        fallback.root.visible = false
        sprite.visible = true
        sprite.texture = idleTexture
        sprite.anchor.set(
          (idlePose.pivotPx.x - idleFrame.offsetPx.x) / idleTexture.width,
          (idlePose.pivotPx.y - idleFrame.offsetPx.y) / idleTexture.height
        )
        sprite.position.set(x, y)
        sprite.scale.set(idleScale * mirror, idleScale)
      } else {
        if (paperDoll) paperDoll.root.visible = false
        const visual = previewVisual
        drawSprite(sprite, visual)
        fallback.root.visible = !visual
        if (visual) {
          sprite.anchor.set(0.5, 1)
          if (previewVisual && preview) sprite.scale.set(preview.height / previewVisual.texture.height)
          sprite.position.set(x, y)
          sprite.scale.x = Math.abs(sprite.scale.x) * mirror
        } else {
          fallback.draw(facing === frame.facing ? frame : { ...frame, facing })
        }
      }
      if (preview?.showCollision && !collision) {
        collision = new Graphics()
        collision.rect(-body.width / 2, -body.height, body.width, body.height).stroke({ color: 0x63e9ff, width: 1 })
        root.addChild(collision)
      }
      if (preview?.showFootAnchor && !footAnchor) {
        footAnchor = new Graphics()
        footAnchor.moveTo(-5, 0).lineTo(5, 0).moveTo(0, -5).lineTo(0, 5).stroke({ color: 0xffe070, width: 1.5 })
        root.addChild(footAnchor)
      }
      if (collision) {
        collision.visible = preview?.showCollision === true
        collision.position.set(x, y)
      }
      if (footAnchor) {
        footAnchor.visible = preview?.showFootAnchor === true
        footAnchor.position.set(x, y)
      }
      const overlayPose =
        !v2 && !staffOptions && preview?.idle.showAttachments ? (dollPose ?? (idleTexture ? idleFrame : undefined)) : undefined
      const attachments = overlayPose?.attachments
      if (attachments && idlePose) {
        if (!attachmentView) {
          attachmentView = new Graphics()
          root.addChild(attachmentView)
        }
        if (attachmentPose !== overlayPose) {
          attachmentView.clear()
          for (const point of Object.values(attachments)) {
            const px = point.x - idlePose.pivotPx.x
            const py = point.y - idlePose.pivotPx.y
            const angle = (point.rotationDeg * Math.PI) / 180
            attachmentView
              .circle(px, py, 3)
              .fill(0xffe070)
              .moveTo(px, py)
              .lineTo(px + Math.cos(angle) * 10, py + Math.sin(angle) * 10)
              .stroke({ color: 0xffe070, width: 2 })
          }
          attachmentPose = overlayPose
        }
        attachmentView.position.set(x, y)
        attachmentView.scale.set(idleScale * mirror, idleScale)
        attachmentView.visible = true
      } else if (attachmentView) {
        attachmentView.visible = false
      }
      const weapon = paperDoll?.root.visible ? paperDoll.weapon : undefined
      const showGrip = preview?.weapon?.showGrip === true
      const showAxis = preview?.weapon?.showBladeAxis === true
      if (weapon && (showGrip || showAxis)) {
        if (!weaponGuide) {
          weaponGuide = new Graphics()
          root.addChild(weaponGuide)
        }
        if (shownWeapon !== weapon || shownGrip !== showGrip || shownAxis !== showAxis) {
          const { grip, tip } = weapon
          weaponGuide.clear()
          if (showAxis) weaponGuide.moveTo(grip.x, grip.y).lineTo(tip.x, tip.y).stroke({ color: 0x63f8ce, width: 2 })
          if (showGrip) weaponGuide.circle(grip.x, grip.y, 4).stroke({ color: 0xffe174, width: 2 })
          shownWeapon = weapon
          shownGrip = showGrip
          shownAxis = showAxis
        }
        weaponGuide.position.set(x, y)
        weaponGuide.scale.set(idleScale * mirror, idleScale)
        weaponGuide.visible = true
      } else if (weaponGuide) {
        weaponGuide.visible = false
      }
      const staff = showingStaff ? paperDoll?.staff : undefined

      if (
        staff &&
        paperDoll?.root.visible &&
        staffOptions?.showStaff &&
        (showingStaff?.index === 0 || showingStaff?.index === 1) &&
        staffPreview
      ) {
        const durations =
          castElapsed !== undefined
            ? staffCandidateTiming
            : (staffDurations ??
              (staffOptions.playRequest?.timing === 'candidate' ? staffCandidateTiming : staffPreview.clip.durationsTicks))

        const chargeDuration = durations[0] + durations[1]

        const elapsed = castElapsed ?? (staffStarted === undefined ? undefined : frame.visualTick - staffStarted)
        const progress = elapsed === undefined ? (showingStaff.index === 0 ? 0 : 1) : Math.max(0, elapsed / chargeDuration)

        const flameFrame = Math.min(3, Math.floor(progress * 4))

        const texture = characterAssets?.textureAt('staff-flame-01', 'charge', flameFrame)

        if (texture) {
          if (!staffFlame) {
            staffFlame = new Sprite({
              anchor: 0.5,
              visible: false,
            })

            root.addChild(staffFlame)
          }

          const origin = paperDoll.toWorld(staff.castOrigin)

          if (staffFlame.texture !== texture) {
            staffFlame.texture = texture
            staffFlame.width = 120
            staffFlame.height = 120
          }
          staffFlame.position.set(origin.x, origin.y)
          staffFlame.visible = true
        } else if (staffFlame) {
          staffFlame.visible = false
        }
      } else if (staffFlame) {
        staffFlame.visible = false
      }

      if (showingStaff?.boundsPx && previewStaffOptions?.showAnchors && idlePose) {
        if (!staffGuide) {
          staffGuide = new Graphics()
          root.addChild(staffGuide)
        }
        if (guidedBounds !== showingStaff.boundsPx || guidedStaff !== staff) {
          const { x, y, width, height } = showingStaff.boundsPx
          const left = x - idlePose.pivotPx.x
          const top = y - idlePose.pivotPx.y
          const span = [left - 24, left + width + 24, staff?.bottom.x ?? 0, staff?.axisEnd.x ?? 0, staff?.lowest.x ?? 0]
          staffGuide
            .clear()
            .rect(left, top, width, height)
            .stroke({ color: 0x78c4eb, width: 2, alpha: 0.85 })
            .moveTo(Math.min(...span), 0)
            .lineTo(Math.max(...span), 0)
            .stroke({ color: 0xcde3f3, width: 2 })
            .circle(0, 0, 4)
            .stroke({ color: 0xcde3f3, width: 1.5 })
          if (staff) {
            staffGuide
              .moveTo(staff.bottom.x, staff.bottom.y)
              .lineTo(staff.axisEnd.x, staff.axisEnd.y)
              .stroke({ color: 0x63f8ce, width: 2.5 })
              .circle(staff.grip.x, staff.grip.y, 6)
              .stroke({ color: 0xffe174, width: 3 })
              .circle(staff.castOrigin.x, staff.castOrigin.y, 7)
              .fill(0xff9347)
            if (staff.lowest.y > 0) {
              staffGuide.moveTo(staff.lowest.x, 0).lineTo(staff.lowest.x, staff.lowest.y).stroke({ color: 0xff6969, width: 2 })
            }
          }
          guidedBounds = showingStaff.boundsPx
          guidedStaff = staff
        }
        staffGuide.position.set(x, y)
        staffGuide.scale.set(idleScale * mirror, idleScale)
        staffGuide.visible = true
      } else if (staffGuide) {
        staffGuide.visible = false
      }
      return staffImpact
    },
  }
}

export function createSharedMonsterView(assets: AtlasScope) {
  const root = new Sprite({ anchor: { x: 0.5, y: 1 }, visible: false })
  return {
    root,
    draw(frame: MonsterVisualFrame, hurt: boolean): boolean {
      const id = monsterVisualIds.get(frame.archetypeId)
      if (id) assets.prepare(id)
      const { state, position, facing, visualTick } = frame
      drawSprite(root, id && state !== 'respawnWait' ? assets.resolve(id, 'idle', state === 'dead' ? 0 : visualTick) : undefined)
      root.position.set(position.x, position.y)
      root.rotation = state === 'dead' ? -Math.PI / 2 : state === 'attack' ? 0.17 * facingScale[facing] : 0
      root.alpha = state === 'rewardPending' ? 0.55 : state === 'dead' ? 0.7 : 1
      root.tint =
        hurt && state !== 'dead' && state !== 'rewardPending'
          ? 0xff9b94
          : state === 'attack'
            ? 0xffbe79
            : state === 'spawning'
              ? 0xbbffe5
              : 0xffffff
      root.scale.x = Math.abs(root.scale.x) * facingScale[facing]
      return root.visible
    },
  }
}

export function createMapSpriteView(
  map: NormalizedMap,
  assets: AtlasScope,
  body: BodySize,
  guide: MapPoint | undefined,
  showLocalPreview: boolean
) {
  const root = new Container()
  const sprites: { readonly id: string; readonly sprite: Sprite }[] = []
  const previewMonsters = showLocalPreview ? new Map<string, MonsterVisualFrame>() : undefined

  function add(id: string, x: number, y: number) {
    assets.prepare(id)
    const sprite = new Sprite({ anchor: { x: 0.5, y: 1 }, visible: false })
    sprite.position.set(x, y)
    root.addChild(sprite)
    sprites.push({ id, sprite })
  }

  if (guide) add(visualIds.guide, guide.position.x, guide.position.y)

  if (showLocalPreview && map.id === 'village') {
    const spawn = map.spawns.find(({ id }) => id === 'spawn_respawn')
    if (spawn) {
      const x = spawn.position.x + body.width / 2
      const y = spawn.position.y + body.height
      add(visualIds.trailTile, x + 58, y + 4)
    }
  }
  if (showLocalPreview) {
    for (const [archetypeId, id] of Object.entries(visualIds.monsters)) {
      for (const spawn of map.monsterSpawns) {
        if (spawn.monsterArchetypeId !== archetypeId) continue
        if (archetypeId !== 'slime') add(id, spawn.position.x, spawn.position.y)
        previewMonsters?.set(spawn.id, { position: spawn.position, state: 'patrol', facing: 'left', visualTick: 0, archetypeId })
        if (map.id !== 'm4') break
      }
    }
    for (const spawn of map.monsterSpawns) {
      const archetypeId = spawn.monsterArchetypeId
      if (!monsterVisualIds.has(archetypeId))
        previewMonsters?.set(spawn.id, { position: spawn.position, state: 'patrol', facing: 'left', visualTick: 0, archetypeId })
    }
    const loot = map.lootFallbacks[0]
    if (loot) add(visualIds.loot, loot.position.x, loot.position.y)
  }

  return {
    root,
    previewMonsters,
    draw(ticks: number) {
      for (const { id, sprite } of sprites) drawSprite(sprite, assets.resolve(id, 'idle', ticks))
    },
    destroy() {
      root.destroy({ children: true })
      assets.destroy()
    },
  }
}
