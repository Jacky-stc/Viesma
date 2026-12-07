import { Fragment, useState, type ReactNode } from 'react'
import catalog from 'virtual:viesma-assets'
import {
  appearanceSlots,
  clothingOffsetLimit,
  clothingScaleRange,
  indexSprites,
  weaponOffsetLimit,
  weaponScaleRange,
  weaponSlots,
  type AppearanceCalibration,
  type StaffCastClip,
  type StaffWeaponAnchors,
  type WeaponCalibration,
} from '../rendering/assets/catalog'
import { createAppearanceCatalog } from '../rendering/assets/character-appearance'
import {
  attackPreviewFrames,
  attackTimings,
  beginnerV2PreviewHeights,
  characterPreviewHeights,
  characterPreviewModes,
  defaultCharacterPreview,
  idlePreviewFrames,
  idlePreviewSpeeds,
  weaponPreviewLengths,
  type CharacterPreviewMode,
  type CharacterPreviewOptions,
  type WeaponFit,
} from '../rendering/character-preview'

import { defaultStaffCastPreview, staffCalibration, staffFrames, type StaffCastPreviewOptions } from '../rendering/staff-cast-preview'

const appearanceCatalog = import.meta.env.DEV ? createAppearanceCatalog(catalog) : undefined

const sprites = import.meta.env.DEV ? indexSprites(catalog) : undefined

const hairPartLabels = { backHair: 'Back Hair', frontHair: 'Front Hair' } as const

const modes: readonly { readonly value: CharacterPreviewMode; readonly label: string }[] = [
  { value: 'base-body', label: 'Static Base Body' },
  { value: 'animated-base-body', label: 'Animated Base Body' },
  { value: 'paper-doll', label: 'Paper Doll' },
  { value: 'character-master', label: 'Character Master' },
  { value: 'modular-v2', label: 'Modular Body V2' },
]

const calibrationFields = [
  { key: 'xPx', label: '水平偏移 X', step: 0.5, unit: ' px' },
  { key: 'yPx', label: '垂直偏移 Y', step: 0.5, unit: ' px' },
  { key: 'scale', label: '等比縮放', step: 0.01, unit: 'x' },
] as const

function useCalibrationCopy() {
  const [copyStatus, setCopyStatus] = useState('')
  async function copy(value: object) {
    const json = JSON.stringify(value)
    try {
      await globalThis.navigator.clipboard.writeText(json)
      setCopyStatus('已複製')
    } catch {
      setCopyStatus(json)
    }
  }
  return { copy, copyStatus, clearCopyStatus: () => setCopyStatus('') }
}

function AppearanceCalibrationControls<Calibration extends AppearanceCalibration>({
  label,
  defaultCalibration,
  offsetLimit,
  disabled,
  calibration,
  onChange,
  scaleRange = [0.5, 1.5],
  extraFields,
  onReset,
  exportValue,
}: {
  readonly label: string
  readonly defaultCalibration: Calibration
  readonly offsetLimit: number
  readonly disabled: boolean
  readonly calibration: Calibration
  readonly onChange: (value: Calibration) => void
  readonly scaleRange?: readonly [number, number]
  readonly extraFields?: (value: Calibration, change: (value: Calibration) => void) => ReactNode
  readonly onReset?: () => void
  readonly exportValue?: (value: Calibration) => object
}) {
  const { copy, copyStatus, clearCopyStatus } = useCalibrationCopy()
  function change(value: Calibration) {
    clearCopyStatus()
    onChange(value)
  }
  return (
    <details className="face-calibration">
      <summary>{label}</summary>
      <fieldset disabled={disabled}>
        {calibrationFields.map(({ key, label, step, unit }) => (
          <label key={key}>
            {label}
            <input
              aria-label={label}
              type="range"
              min={key === 'scale' ? scaleRange[0] : -offsetLimit}
              max={key === 'scale' ? scaleRange[1] : offsetLimit}
              step={step}
              value={calibration[key]}
              onChange={(event) => change({ ...calibration, [key]: event.target.valueAsNumber })}
            />
            <output>
              {calibration[key]}
              {unit}
            </output>
          </label>
        ))}
        {extraFields?.(calibration, change)}
        <div className="face-calibration-actions">
          <button
            type="button"
            onClick={() => {
              clearCopyStatus()
              if (onReset) onReset()
              else change(defaultCalibration)
            }}
          >
            重置校正
          </button>
          <button
            type="button"
            onClick={() => void copy(exportValue?.(calibration) ?? calibration)}
          >
            複製校正 JSON
          </button>
        </div>
        <output aria-live="polite">{copyStatus}</output>
      </fieldset>
    </details>
  )
}

function StaffNumberInput({
  label,
  value,
  min,
  max,
  integer = false,
  onChange,
}: {
  readonly label: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly integer?: boolean
  readonly onChange: (value: number) => void
}) {
  return (
    <label>
      {label}
      <input
        key={value}
        type="number"
        min={min}
        max={max}
        step={integer ? 1 : 'any'}
        defaultValue={value}
        onBlur={(event) => {
          const input = event.currentTarget
          if (input.value !== '' && input.validity.valid) onChange(input.valueAsNumber)
          else input.value = String(value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
    </label>
  )
}

function StaffCastControls({
  clip,
  staff,
  defaultLength,
  textureWidth,
  textureHeight,
  options,
  playing,
  update,
}: {
  readonly clip: StaffCastClip
  readonly staff: StaffWeaponAnchors
  readonly defaultLength: number
  readonly textureWidth: number
  readonly textureHeight: number
  readonly options: StaffCastPreviewOptions
  readonly playing: boolean
  readonly update: (patch: Partial<StaffCastPreviewOptions>) => void
}) {
  const calibration = staffCalibration(clip, staff, defaultLength, options)
  const selected = options.frame
  const fit = selected === 'idle' ? undefined : (options.frames[selected] ?? clip.frames[selected].mainHand)
  const { copy, copyStatus, clearCopyStatus } = useCalibrationCopy()
  function change(patch: Partial<StaffCastPreviewOptions>) {
    clearCopyStatus()
    update(patch)
  }
  function updateFrame(mainHand: NonNullable<typeof fit>) {
    if (selected !== 'idle') change({ frames: { ...options.frames, [selected]: mainHand }, playRequest: null })
  }
  return (
    <div className="staff-calibration">
      <label>
        Staff Frame
        <select
          value={options.frame}
          onChange={(event) => {
            const frame = staffFrames.find((value) => String(value) === event.target.value)
            change({ frame: frame ?? 'idle', playRequest: null })
          }}
        >
          <option value="idle">Idle · 持杖待機</option>
          {clip.frames.map(({ index, name }) => (
            <option
              key={index}
              value={index}
            >
              F{index} {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Staff Timing
        <select
          value={options.timing}
          onChange={(event) => change({ timing: event.target.value === 'candidate' ? 'candidate' : 'source', playRequest: null })}
        >
          <option value="source">PXO · {clip.sourceFps} FPS</option>
          <option value="candidate">30 FPS · 4/3/7 ticks</option>
        </select>
      </label>
      <button
        type="button"
        disabled={playing}
        onClick={() => change({ frame: 'idle', playRequest: { timing: options.timing } })}
      >
        Play Staff Cast
      </button>
      <label>
        Staff Body
        <select
          value={options.body}
          onChange={(event) => change({ body: event.target.value === 'png' ? 'png' : 'pxo' })}
        >
          <option value="pxo">PXO · 六片圖層</option>
          <option value="png">PNG · 原始對照</option>
        </select>
      </label>
      <fieldset>
        <legend>Staff · 共用校正</legend>
        <StaffNumberInput
          label="Staff Length WU"
          value={calibration.lengthWorldUnits}
          min={1}
          max={2048}
          integer
          onChange={(lengthWorldUnits) => change({ lengthWorldUnits })}
        />
        {(['gripPx', 'castOriginPx'] as const).map((key) => {
          const label = key === 'gripPx' ? 'Grip' : 'Cast Origin'
          return (['x', 'y'] as const).map((axis) => (
            <StaffNumberInput
              key={key + axis}
              label={`${label} ${axis.toUpperCase()}`}
              value={calibration[key][axis]}
              min={axis === 'y' ? 0 : key === 'gripPx' ? staff.bottomPx.x + 0.000001 : calibration.gripPx.x + 0.000001}
              max={axis === 'y' ? textureHeight - 0.000001 : (key === 'gripPx' ? calibration.castOriginPx.x : textureWidth) - 0.000001}
              onChange={(value) => change({ [key]: { ...calibration[key], [axis]: value } })}
            />
          ))
        })}
      </fieldset>
      {fit && (
        <fieldset key={selected}>
          <legend>F{selected} · 持杖</legend>
          {(['x', 'y', 'rotationDeg'] as const).map((key) => (
            <StaffNumberInput
              key={key}
              label={key === 'rotationDeg' ? 'Rotation °' : `Hand ${key.toUpperCase()}`}
              value={fit[key]}
              min={key === 'rotationDeg' ? -180 : 0}
              max={key === 'rotationDeg' ? 180 : 384}
              onChange={(value) => updateFrame({ ...fit, [key]: value })}
            />
          ))}
        </fieldset>
      )}
      <label>
        <input
          type="checkbox"
          checked={options.showStaff}
          onChange={(event) => change({ showStaff: event.target.checked })}
        />
        Show staff
      </label>
      <label>
        <input
          type="checkbox"
          checked={options.showAnchors}
          onChange={(event) => change({ showAnchors: event.target.checked })}
        />
        Show anchors
      </label>
      <div className="face-calibration-actions">
        <button
          type="button"
          onClick={() => change(defaultStaffCastPreview)}
        >
          重置校正
        </button>
        <button
          type="button"
          onClick={() => void copy(calibration)}
        >
          複製 Staff 校正 JSON
        </button>
      </div>
      <output aria-live="polite">{copyStatus}</output>
    </div>
  )
}

export function CharacterPreviewControls({
  onChange,
  staffCastPlaying,
}: {
  readonly onChange: (options: CharacterPreviewOptions) => void
  readonly staffCastPlaying: boolean
}) {
  const [options, setOptions] = useState(defaultCharacterPreview)
  const isV2 = options.mode === 'modular-v2'
  const heights = isV2 ? beginnerV2PreviewHeights : characterPreviewHeights
  const v2 = isV2 ? catalog.beginnerV2 : undefined
  const { appearance, appearanceOverrides } = options
  const attack = options.mode === 'paper-doll' && options.pose === 'attack' ? catalog.beginnerAttack?.[options.attack.frame] : undefined
  const staffClip = options.mode === 'paper-doll' && options.pose === 'staff-cast' ? catalog.staffCast : undefined
  const staffWeapon = staffClip && appearanceCatalog?.selectStaff(staffClip.weaponAppearanceId)
  const staffTexture = staffWeapon && sprites?.get(staffWeapon.spriteId)?.sprite.clips.idle?.frames[0]
  const showDiagnosticLayers = !attack && options.showDiagnosticLayers
  const parts = appearanceCatalog?.select(appearance)
  const clothing = appearanceCatalog?.selectClothing(options.clothingId)
  const weapon = appearanceCatalog?.selectWeapon(options.weapon.id)
  const weaponFit = attack
    ? (options.attack.weapon.get(attack.index) ?? { slot: null, lengthWorldUnits: null, calibration: null })
    : options.weapon
  const fittedDefaults = attack?.weaponCalibration
  const weaponDefaults = weapon && {
    calibration: fittedDefaults
      ? { xPx: fittedDefaults.xPx, yPx: fittedDefaults.yPx, scale: fittedDefaults.scale, rotationDeg: fittedDefaults.rotationDeg }
      : weapon.defaultCalibration,
    lengthWorldUnits: fittedDefaults?.lengthWorldUnits ?? weapon.defaultLengthWorldUnits,
    slot: fittedDefaults?.slot ?? weapon.defaultSlot,
  }
  const appearanceCopy = useCalibrationCopy()
  function update(patch: Partial<CharacterPreviewOptions>) {
    const next = { ...options, ...patch }
    if (next.staffCast.playRequest && (next.mode !== 'paper-doll' || next.pose !== 'staff-cast')) {
      next.staffCast = { ...next.staffCast, playRequest: null }
    }
    appearanceCopy.clearCopyStatus()
    setOptions(next)
    onChange(next)
  }
  function updateIdle(patch: Partial<CharacterPreviewOptions['idle']>) {
    update({ idle: { ...options.idle, ...patch } })
  }
  function updateWeapon(patch: Partial<CharacterPreviewOptions['weapon']>) {
    update({ weapon: { ...options.weapon, ...patch } })
  }
  function updateWeaponFit(patch: Partial<WeaponFit>) {
    if (attack) {
      const weapon = new Map(options.attack.weapon)
      weapon.set(attack.index, { ...weaponFit, ...patch })
      updateAttack({ weapon })
    } else updateWeapon(patch)
  }
  function updateAttack(patch: Partial<CharacterPreviewOptions['attack']>) {
    update({ attack: { ...options.attack, ...patch } })
  }
  const facingControl = (
    <label>
      本機角色朝向
      <select
        value={options.facing}
        onChange={(event) => {
          const value = event.target.value
          update({ facing: value === 'left' || value === 'right' ? value : 'gameplay' })
        }}
      >
        <option value="gameplay">跟隨操作</option>
        <option value="left">向左</option>
        <option value="right">向右</option>
      </select>
    </label>
  )

  return (
    <details className="character-preview">
      <summary>角色預覽</summary>
      <div className="character-preview-options">
        <label>
          角色素材
          <select
            value={options.mode}
            onChange={(event) => {
              const mode = modes.find(({ value }) => value === event.target.value)?.value
              if (mode !== undefined) update({ mode, height: characterPreviewModes[mode].defaultHeight })
            }}
          >
            {modes.map(({ value, label }) => (
              <option
                key={value}
                value={value}
              >
                {label}
              </option>
            ))}
          </select>
        </label>
        {options.mode === 'paper-doll' && (catalog.beginnerAttack || catalog.staffCast) && (
          <label>
            姿勢
            <select
              value={options.pose}
              onChange={(event) => {
                const pose = event.target.value
                if (pose === 'attack')
                  update({
                    pose,
                    showDiagnosticLayers: false,
                    weapon: { ...options.weapon, id: options.weapon.id ?? 'training-sword-01' },
                  })
                else if (pose === 'staff-cast') update({ pose, showDiagnosticLayers: false })
                else update({ pose: 'idle' })
              }}
            >
              <option value="idle">Idle</option>
              {catalog.beginnerAttack && <option value="attack">Attack · One-hand Slash 02</option>}
              {catalog.staffCast && <option value="staff-cast">Staff Cast Preview</option>}
            </select>
          </label>
        )}
        {staffClip && facingControl}
        {staffClip && staffWeapon && staffTexture && (
          <StaffCastControls
            clip={staffClip}
            staff={staffWeapon.staff}
            defaultLength={staffWeapon.defaultLengthWorldUnits}
            textureWidth={staffTexture.width}
            textureHeight={staffTexture.height}
            options={options.staffCast}
            playing={staffCastPlaying}
            update={(patch) => update({ staffCast: { ...options.staffCast, ...patch } })}
          />
        )}
        {attack && (
          <>
            <label>
              Attack Frame
              <select
                aria-label="Attack Frame"
                value={options.attack.frame}
                onChange={(event) => {
                  const frame = attackPreviewFrames.find((index) => String(index) === event.target.value)
                  if (frame !== undefined) updateAttack({ frame, playback: 'still' })
                }}
              >
                <option value="0">F0 Windup</option>
                <option value="1">F1 Strike</option>
                <option value="2">F2 Recovery</option>
              </select>
            </label>
            <label>
              視覺時序
              <select
                aria-label="Attack timing"
                value={options.attack.durations.join('/')}
                onChange={(event) => {
                  const durations = Object.values(attackTimings).find((entry) => entry.join('/') === event.target.value)
                  if (durations) updateAttack({ durations, serial: options.attack.serial + 1 })
                }}
              >
                <option value="4/1/9">A · 4/1/9 ticks</option>
                <option value="4/3/7">B · 4/3/7 ticks</option>
                {!Object.values(attackTimings).some((entry) => entry.join('/') === options.attack.durations.join('/')) && (
                  <option
                    value={options.attack.durations.join('/')}
                    disabled
                  >
                    Custom
                  </option>
                )}
              </select>
            </label>
            <label>
              Frame duration
              <input
                aria-label="Frame duration"
                type="number"
                min={1}
                max={30}
                value={options.attack.durations[options.attack.frame]}
                onChange={(event) => {
                  const duration = event.target.valueAsNumber
                  if (!Number.isInteger(duration) || duration < 1 || duration > 30) return
                  const durations: [number, number, number] = [...options.attack.durations]
                  durations[options.attack.frame] = duration
                  updateAttack({ durations, serial: options.attack.serial + 1 })
                }}
              />
            </label>
            <label>
              Playback speed
              <select
                aria-label="Attack playback speed"
                value={options.attack.speed}
                onChange={(event) => {
                  const speed = idlePreviewSpeeds.find((value) => String(value) === event.target.value)
                  if (speed !== undefined) updateAttack({ speed, serial: options.attack.serial + 1 })
                }}
              >
                {idlePreviewSpeeds.map((speed) => (
                  <option
                    key={speed}
                    value={speed}
                  >
                    {speed}x
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => updateAttack({ playback: 'loop', serial: options.attack.serial + 1 })}
            >
              Attack Loop
            </button>
            <button
              type="button"
              onClick={() => updateAttack({ playback: 'once', serial: options.attack.serial + 1 })}
            >
              Play Once
            </button>
            <button
              type="button"
              onClick={() =>
                updateAttack({ playback: 'still', frame: options.attack.frame === 2 ? 0 : options.attack.frame === 0 ? 1 : 2 })
              }
            >
              Frame Step
            </button>
            <button
              type="button"
              onClick={() => updateAttack({ playback: 'gameplay' })}
            >
              Gameplay Attack
            </button>
          </>
        )}
        {!staffClip && !attack && (options.mode === 'animated-base-body' || options.mode === 'paper-doll') && (
          <>
            <button
              type="button"
              onClick={() => updateIdle({ playing: !options.idle.playing, frame: null })}
            >
              {options.idle.playing ? 'Pause' : 'Play'}
            </button>
            <label>
              動畫幀
              <select
                value={options.idle.frame ?? ''}
                onChange={(event) => {
                  const frame = idlePreviewFrames.find((value) => String(value) === event.target.value)
                  updateIdle({ frame: frame ?? null, playing: frame === undefined })
                }}
              >
                <option value="">自動</option>
                {idlePreviewFrames.map((frame) => (
                  <option
                    key={frame}
                    value={frame}
                  >
                    Frame {frame}
                  </option>
                ))}
              </select>
            </label>
            <label>
              播放速度
              <select
                value={options.idle.speed}
                onChange={(event) => {
                  const speed = idlePreviewSpeeds.find((value) => String(value) === event.target.value)
                  if (speed !== undefined) updateIdle({ speed })
                }}
              >
                {idlePreviewSpeeds.map((speed) => (
                  <option
                    key={speed}
                    value={speed}
                  >
                    {speed}x
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {!staffClip && (options.mode === 'animated-base-body' || options.mode === 'paper-doll') && (
          <label>
            <input
              type="checkbox"
              checked={options.idle.showAttachments}
              onChange={(event) => updateIdle({ showAttachments: event.target.checked })}
            />
            掛載點
          </label>
        )}
        {options.mode === 'paper-doll' && (
          <>
            {appearanceCatalog &&
              (
                [
                  ['hairId', 'Hair', appearanceCatalog.hair],
                  ['faceId', 'Face', appearanceCatalog.face],
                ] as const
              ).map(([key, label, choices]) => (
                <label key={key}>
                  {label}
                  <select
                    aria-label={label}
                    value={appearance[key] ?? ''}
                    onChange={(event) => {
                      const id = event.target.value
                      update({ appearance: { ...appearance, [key]: choices.has(id) ? id : null } })
                    }}
                  >
                    <option value="">None</option>
                    {[...choices].map(([id, { label }]) => (
                      <option
                        key={id}
                        value={id}
                      >
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            {!staffClip &&
              appearanceSlots.map((slot) => {
                const part = parts?.[slot]
                if (!part) return null
                const { spriteId, defaultCalibration } = part
                const label = slot === 'face' ? part.label : hairPartLabels[slot]
                return (
                  <Fragment key={spriteId}>
                    <label>
                      <input
                        type="checkbox"
                        checked={!appearanceOverrides.hidden.has(spriteId)}
                        disabled={showDiagnosticLayers}
                        onChange={(event) => {
                          const hidden = new Set(appearanceOverrides.hidden)
                          if (event.target.checked) hidden.delete(spriteId)
                          else hidden.add(spriteId)
                          update({ appearanceOverrides: { ...appearanceOverrides, hidden } })
                        }}
                      />
                      {label} 圖層
                    </label>
                    <AppearanceCalibrationControls
                      label={label + ' 校正'}
                      defaultCalibration={defaultCalibration}
                      offsetLimit={slot === 'face' ? 32 : 64}
                      disabled={showDiagnosticLayers}
                      calibration={appearanceOverrides.calibrations.get(spriteId) ?? defaultCalibration}
                      onChange={(value) => {
                        const calibrations = new Map(appearanceOverrides.calibrations)
                        calibrations.set(spriteId, value)
                        update({ appearanceOverrides: { ...appearanceOverrides, calibrations } })
                      }}
                    />
                  </Fragment>
                )
              })}
            {!staffClip && (
              <button
                type="button"
                disabled={showDiagnosticLayers}
                onClick={() =>
                  void appearanceCopy.copy({
                    ...appearance,
                    calibrations: Object.fromEntries(
                      Object.values(parts ?? {}).map(({ spriteId, defaultCalibration }) => [
                        spriteId,
                        appearanceOverrides.calibrations.get(spriteId) ?? defaultCalibration,
                      ])
                    ),
                  })
                }
              >
                複製完整外觀校正 JSON
              </button>
            )}
            {appearanceCopy.copyStatus && <output aria-live="polite">{appearanceCopy.copyStatus}</output>}
            {attack ? (
              <label>
                Attack 素體
                <select
                  value={options.attackBody}
                  onChange={(event) => {
                    const value = event.target.value
                    update({ attackBody: value === 'source' || value === 'full' ? value : 'modular' })
                  }}
                >
                  <option value="source">原畫對位</option>
                  <option value="full">標準化完整素體</option>
                  <option value="modular">六片重組</option>
                </select>
              </label>
            ) : (
              !staffClip && (
                <label>
                  <input
                    type="checkbox"
                    checked={options.modularBody}
                    disabled={showDiagnosticLayers}
                    onChange={(event) => update({ modularBody: event.target.checked })}
                  />
                  六片素體
                </label>
              )
            )}
            {!attack && appearanceCatalog && appearanceCatalog.clothing.size > 0 && (
              <label>
                {staffClip ? 'Clothing · Idle' : 'Clothing'}
                <select
                  aria-label="Clothing"
                  value={options.clothingId ?? ''}
                  disabled={showDiagnosticLayers}
                  onChange={(event) => {
                    const selected = appearanceCatalog.selectClothing(event.target.value)
                    update({ clothingId: selected?.appearanceId ?? null, modularBody: Boolean(selected) || options.modularBody })
                  }}
                >
                  <option value="">None</option>
                  {[...appearanceCatalog.clothing.values()].map(({ appearanceId, label }) => (
                    <option
                      key={appearanceId}
                      value={appearanceId}
                    >
                      {appearanceId === 'diagnostic-shirt' ? 'Diagnostic Clothing' : label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!attack && clothing?.fitting && (
              <AppearanceCalibrationControls
                label={`${clothing.label} 校正`}
                offsetLimit={clothingOffsetLimit}
                scaleRange={clothingScaleRange}
                disabled={(!options.modularBody && !staffClip) || showDiagnosticLayers}
                defaultCalibration={clothing.fitting.defaultCalibration}
                calibration={options.clothingCalibrations.get(clothing.appearanceId) ?? clothing.fitting.defaultCalibration}
                onChange={(value) => {
                  const values = new Map(options.clothingCalibrations)
                  values.set(clothing.appearanceId, value)
                  update({ clothingCalibrations: values })
                }}
              />
            )}
            {!staffClip && appearanceCatalog && appearanceCatalog.weapons.size > 0 && (
              <label>
                Weapon
                <select
                  aria-label="Weapon"
                  value={options.weapon.id ?? ''}
                  disabled={showDiagnosticLayers}
                  onChange={(event) => {
                    const selected = appearanceCatalog.selectWeapon(event.target.value)
                    update({
                      modularBody: (!attack && Boolean(selected)) || options.modularBody,
                      weapon: {
                        ...options.weapon,
                        id: selected?.appearanceId ?? null,
                        ...(attack ? {} : { calibration: null, lengthWorldUnits: null, slot: null }),
                        visible: true,
                      },
                    })
                  }}
                >
                  <option value="">None</option>
                  {[...appearanceCatalog.weapons.values()].map(({ appearanceId, label }) => (
                    <option
                      key={appearanceId}
                      value={appearanceId}
                    >
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!staffClip && weapon && weaponDefaults && (
              <>
                <label>
                  <input
                    type="checkbox"
                    checked={options.weapon.visible}
                    disabled={showDiagnosticLayers}
                    onChange={(event) => updateWeapon({ visible: event.target.checked })}
                  />
                  顯示武器
                </label>
                <label>
                  武器尺寸
                  <select
                    value={weaponFit.lengthWorldUnits ?? weaponDefaults.lengthWorldUnits}
                    disabled={showDiagnosticLayers}
                    onChange={(event) => {
                      const length = weaponPreviewLengths.find((value) => String(value) === event.target.value)
                      if (length !== undefined) updateWeaponFit({ lengthWorldUnits: length })
                    }}
                  >
                    {weaponPreviewLengths.map((length) => (
                      <option
                        key={length}
                        value={length}
                      >
                        {length} WU
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  武器遮擋
                  <select
                    value={weaponFit.slot ?? weaponDefaults.slot}
                    disabled={showDiagnosticLayers}
                    onChange={(event) => {
                      const slot = weaponSlots.find((value) => value === event.target.value)
                      if (slot) updateWeaponFit({ slot })
                    }}
                  >
                    <option value="weaponBack">
                      {attack && options.attackBody !== 'modular' && options.attack.playback !== 'gameplay'
                        ? '完整素體後方'
                        : '軀幹前、近臂後'}
                    </option>
                    <option value="weaponFront">手臂前方</option>
                  </select>
                </label>
                {(
                  [
                    ['showGrip', '握柄支點'],
                    ['showBladeAxis', '劍刃軸'],
                  ] as const
                ).map(([flag, caption]) => (
                  <label key={flag}>
                    <input
                      type="checkbox"
                      checked={options.weapon[flag]}
                      disabled={showDiagnosticLayers}
                      onChange={(event) => updateWeapon({ [flag]: event.target.checked })}
                    />
                    {caption}
                  </label>
                ))}
                <AppearanceCalibrationControls<WeaponCalibration>
                  label={`${weapon.label} 校正`}
                  offsetLimit={weaponOffsetLimit}
                  scaleRange={weaponScaleRange}
                  disabled={showDiagnosticLayers}
                  defaultCalibration={weaponDefaults.calibration}
                  calibration={weaponFit.calibration ?? weaponDefaults.calibration}
                  onChange={(calibration) => updateWeaponFit({ calibration })}
                  onReset={() => updateWeaponFit({ calibration: null, lengthWorldUnits: null, slot: null })}
                  exportValue={(value) => ({
                    ...value,
                    lengthWorldUnits: weaponFit.lengthWorldUnits ?? weaponDefaults.lengthWorldUnits,
                    slot: weaponFit.slot ?? weaponDefaults.slot,
                  })}
                  extraFields={(value, change) => (
                    <label>
                      旋轉偏移
                      <input
                        aria-label="旋轉偏移"
                        type="range"
                        min={-180}
                        max={180}
                        step={1}
                        value={value.rotationDeg}
                        onChange={(event) => change({ ...value, rotationDeg: event.target.valueAsNumber })}
                      />
                      <output>{value.rotationDeg}°</output>
                    </label>
                  )}
                />
              </>
            )}
            {!staffClip && !attack && (
              <label>
                <input
                  type="checkbox"
                  checked={options.showDiagnosticLayers}
                  onChange={(event) => update({ showDiagnosticLayers: event.target.checked })}
                />
                測試外觀圖層
              </label>
            )}
            <label>
              <input
                type="checkbox"
                checked={options.showLayerOrder}
                onChange={(event) => update({ showLayerOrder: event.target.checked })}
              />
              圖層順序
            </label>
          </>
        )}
        {v2 &&
          (
            [
              ['Hair', 'showV2Hair', v2.hair],
              ['Face', 'showV2Face', v2.face],
            ] as const
          ).map(([label, option, part]) => (
            <label key={option}>
              {label}
              <select
                aria-label={label}
                value={options[option] ? part.appearanceId : ''}
                onChange={(event) => update({ [option]: event.target.value === part.appearanceId })}
              >
                <option value="">None</option>
                <option value={part.appearanceId}>{part.label}</option>
              </select>
            </label>
          ))}
        <label>
          角色高度
          <select
            value={staffClip ? 80 : options.height}
            disabled={Boolean(staffClip)}
            onChange={(event) => {
              const height = heights.find((value) => String(value) === event.target.value)
              if (height !== undefined) update({ height })
            }}
          >
            {heights.map((height) => (
              <option
                key={height}
                value={height}
              >
                {height}
              </option>
            ))}
          </select>
        </label>
        {!staffClip && facingControl}
        <label>
          <input
            type="checkbox"
            checked={options.showCollision}
            onChange={(event) => update({ showCollision: event.target.checked })}
          />
          角色碰撞框
        </label>
        <label>
          <input
            type="checkbox"
            checked={options.showFootAnchor}
            onChange={(event) => update({ showFootAnchor: event.target.checked })}
          />
          腳底錨點
        </label>
      </div>
    </details>
  )
}
