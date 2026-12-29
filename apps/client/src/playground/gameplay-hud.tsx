import { Backpack, ChartNoAxesColumnIncreasing, ChevronUp, Flame, FlaskRound, Menu, Settings, Sword, Swords } from 'lucide-react'
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import catalog from 'virtual:viesma-assets'
import { touchControls } from '../input/browser-input'
import type { MultiplayerPresentation } from '../multiplayer/run-multiplayer'
import { hudExperience, hudNumber, hudPotions, hudProgress } from './hud-values'
import { lootFeedback } from './loot-feedback'

type HudState = Pick<
  MultiplayerPresentation,
  'hp' | 'maxHp' | 'mp' | 'maxMp' | 'progression' | 'inventory' | 'consumeStatus' | 'pickupStatus' | 'spawnProtected'
> & { readonly dead: boolean }

export type GameplayHudHandle = { update: (next: MultiplayerPresentation) => void }

const labels = {
  attack: ['普攻', 'J'],
  fireBurst: ['Fire Burst', 'L'],
  hpPotion: ['HP 藥水', '1'],
  mpPotion: ['MP 藥水', '2'],
} as const

const shortcutIcons = { attack: Sword, fireBurst: Flame, hpPotion: FlaskRound, mpPotion: FlaskRound }
const portraitLayers = ['back-hair-red-01', 'base-body', 'face-01', 'front-hair-red-01'].map((part) => ({
  part,
  atlas: catalog.atlases.find(({ id }) => id === `beginner-${part}-atlas`),
}))
const divider = catalog.hudImages?.['hud-identity-divider']
const avatarFrame = catalog.hudImages?.['hud-avatar-frame']
const expFrame = catalog.hudImages?.['hud-exp-frame']
const levelBadge = catalog.hudImages?.['hud-level-badge']
const expGlow = catalog.hudImages?.['hud-exp-glow']

function StatBar({ label, progress }: { readonly label: 'HP' | 'MP'; readonly progress: ReturnType<typeof hudProgress> }) {
  const { ratio, text } = progress
  const frame = catalog.hudImages?.[label === 'HP' ? 'hud-hp-frame' : 'hud-mp-frame']
  return (
    <div className={`gameplay-bar gameplay-bar-${label.toLowerCase()}`}>
      <span aria-label={label === 'MP' ? '目前 MP' : undefined}>
        <b>{label}</b> {text}
      </span>
      <div
        className="gameplay-vital-track"
        role="progressbar"
        aria-label={label}
        aria-valuetext={text}
        aria-valuenow={ratio * 100}
      >
        <div style={{ inlineSize: `${ratio * 100}%` }} />
      </div>
      {frame && (
        <img
          src={import.meta.env.BASE_URL + frame.output}
          alt=""
        />
      )}
    </div>
  )
}

function ExperienceBar({ progress }: { readonly progress: ReturnType<typeof hudExperience> }) {
  const percent = progress.ratio * 100
  return (
    <div
      className="gameplay-bar gameplay-bar-exp"
      style={expFrame && { backgroundImage: `url("${import.meta.env.BASE_URL}${expFrame.output}")` }}
    >
      <span>
        EXP {progress.text}
        {progress.text.includes('/') && !progress.text.includes('—') && ` (${percent.toFixed(1)}%)`}
      </span>
      <div
        className="gameplay-exp-track"
        role="progressbar"
        aria-label="EXP"
        aria-valuenow={percent}
        aria-valuetext={progress.text}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="gameplay-exp-fill"
          style={{ inlineSize: `${percent}%` }}
          aria-hidden="true"
        >
          {expGlow && (
            <img
              className="gameplay-exp-glow"
              src={import.meta.env.BASE_URL + expGlow.output}
              alt=""
            />
          )}
        </div>
      </div>
    </div>
  )
}

export function GameplayHud({
  ref,
  name,
  unavailable,
  onInventory,
  onAp,
}: {
  readonly ref: Ref<GameplayHudHandle>
  readonly name: string
  readonly unavailable: boolean
  readonly onInventory: () => void
  readonly onAp: () => void
}) {
  const [hud, setHud] = useState<HudState>()
  useImperativeHandle(
    ref,
    () => ({
      update(next) {
        const { hp, maxHp, mp, maxMp, progression, inventory, pickupStatus, consumeStatus, spawnProtected } = next
        // Each selected session starts with a full owner snapshot. Keep the last display
        // during a room handoff until both private projections arrive for the new binding.
        if (!progression || !inventory) return
        const dead = next.state === 'death'
        setHud((previous) =>
          previous?.hp === hp &&
          previous.maxHp === maxHp &&
          previous.mp === mp &&
          previous.maxMp === maxMp &&
          previous.progression === progression &&
          previous.inventory === inventory &&
          previous.pickupStatus === pickupStatus &&
          previous.consumeStatus === consumeStatus &&
          previous.dead === dead &&
          previous.spawnProtected === spawnProtected
            ? previous
            : { hp, maxHp, mp, maxMp, progression, inventory, pickupStatus, consumeStatus, dead, spawnProtected }
        )
      },
    }),
    []
  )
  const menuRef = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<'main' | 'skills' | 'settings' | null>(null)
  const [showKeys, setShowKeys] = useState(true)
  useEffect(() => {
    const root = menuRef.current
    const stage = root?.closest<HTMLElement>('.playground-scene')
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root?.contains(event.target)) setMenu(null)
    }
    function key(event: KeyboardEvent) {
      if (event.code === 'Escape' && menu) {
        setMenu(null)
        stage?.focus()
      }
      if (event.target !== stage || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
      if (event.code === 'KeyS') setMenu(menu === 'skills' ? null : 'skills')
      if (event.code === 'KeyI' || event.code === 'KeyK') setMenu(null)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', key)
    }
  }, [menu])
  const bag = hud?.inventory?.bag
  const potions = useMemo(() => hudPotions(bag), [bag])
  const progression = hud?.progression
  const inactive = !hud || unavailable || hud.dead

  return (
    <section
      className="gameplay-hud"
      aria-label="Beginner 狀態"
    >
      <div className="gameplay-feedback">
        {hud?.dead && <span role="status">已倒下，等待返回 Village</span>}
        {hud?.spawnProtected && <span role="status">重生保護</span>}
        <span
          role="status"
          aria-label="拾取結果"
        >
          {hud?.pickupStatus && lootFeedback('pickup', hud.pickupStatus)}
        </span>
        <span
          role="status"
          aria-label="藥水使用結果"
        >
          {hud?.consumeStatus && lootFeedback('consume', hud.consumeStatus)}
        </span>
      </div>
      <div
        className="playground-touch gameplay-controls"
        role="group"
        aria-label="觸控操作"
      >
        <div className="playground-directions">
          {touchControls.slice(0, 3).map(({ control, label, text }) => (
            <button
              key={control}
              type="button"
              data-input-control={control}
              aria-label={label}
              tabIndex={-1}
            >
              {text}
            </button>
          ))}
        </div>
        <div className="playground-actions">
          {touchControls
            .slice(3)
            .filter(({ control }) => !(control in labels))
            .map(({ control, label, text }) => (
              <button
                key={control}
                type="button"
                data-input-control={control}
                aria-label={label}
              >
                {text}
              </button>
            ))}
        </div>
      </div>
      <div className="gameplay-readout">
        <div className="gameplay-status-layout">
          <div className="gameplay-identity">
            <div
              className="gameplay-avatar"
              aria-hidden="true"
            >
              <div className="gameplay-portrait">
                {portraitLayers.map(({ part, atlas }) =>
                  atlas ? (
                    <img
                      key={part}
                      className={part}
                      src={import.meta.env.BASE_URL + atlas.output}
                      alt=""
                    />
                  ) : null
                )}
              </div>
              {avatarFrame && (
                <img
                  src={import.meta.env.BASE_URL + avatarFrame.output}
                  alt=""
                />
              )}
            </div>
            <strong>{name}</strong>
            <span
              className="gameplay-level"
              style={levelBadge && { backgroundImage: `url("${import.meta.env.BASE_URL}${levelBadge.output}")` }}
            >
              Lv. {hudNumber(progression?.level)}
            </span>
            {divider && (
              <span
                className="gameplay-divider"
                style={{ backgroundImage: `url("${import.meta.env.BASE_URL}${divider.output}")` }}
                aria-hidden="true"
              />
            )}
            <span className="gameplay-gold">金幣 {hudNumber(hud?.inventory?.currency)}</span>
          </div>
          <div className="gameplay-vitals">
            <StatBar
              label="HP"
              progress={hudProgress(hud?.hp, hud?.maxHp)}
            />
            <StatBar
              label="MP"
              progress={hudProgress(hud?.mp, hud?.maxMp)}
            />
            <ExperienceBar
              key={progression?.level}
              progress={hudExperience(progression)}
            />
          </div>
          <div className="gameplay-shortcuts playground-touch">
            {' '}
            {touchControls
              .filter(({ control }) => control in labels)
              .map(({ control, label }) => {
                const shortcut = control in labels ? labels[control as keyof typeof labels] : undefined
                const Icon = shortcutIcons[control as keyof typeof shortcutIcons]
                const potion = control === 'hpPotion' || control === 'mpPotion'
                const quantity = potion ? potions?.[control] : undefined
                const disabled = inactive || (potion && (hud?.consumeStatus === 'PENDING' || quantity === 0))
                return (
                  <button
                    key={control}
                    type="button"
                    data-input-control={control}
                    className="gameplay-shortcut"
                    data-input-shortcut={shortcut ? '' : undefined}
                    aria-label={shortcut?.[0] ?? label}
                    aria-disabled={disabled}
                  >
                    {shortcut && showKeys && <kbd>{shortcut[1]}</kbd>}
                    <Icon aria-hidden="true" />
                    {potion && <small aria-label={`${label}數量`}>×{hudNumber(quantity)}</small>}
                  </button>
                )
              })}
          </div>
          <div
            className="gameplay-menus"
            ref={menuRef}
          >
            <button
              type="button"
              className="gameplay-menu-trigger"
              aria-expanded={!!menu}
              onClick={() => setMenu(menu ? null : 'main')}
            >
              <Menu /> MENU <ChevronUp />
            </button>
            {menu && (
              <div className="gameplay-menu-list">
                {menu === 'main' ? (
                  <>
                    <button
                      type="button"
                      disabled={!hud || unavailable}
                      aria-label="物品欄（I）"
                      onClick={() => {
                        setMenu(null)
                        onInventory()
                      }}
                    >
                      <Backpack />
                      物品欄 (I)
                    </button>
                    <button
                      type="button"
                      disabled={!hud || unavailable}
                      aria-label="能力點數（K）"
                      onClick={() => {
                        setMenu(null)
                        onAp()
                      }}
                    >
                      <ChartNoAxesColumnIncreasing />
                      能力點數 (K)
                    </button>
                    <button
                      type="button"
                      onClick={() => setMenu('skills')}
                    >
                      <Swords />
                      技能 (S)
                    </button>
                    <button
                      type="button"
                      onClick={() => setMenu('settings')}
                    >
                      <Settings />
                      系統設定
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setMenu('main')}
                    >
                      ‹ {menu === 'skills' ? '技能' : '系統設定'}
                    </button>
                    {menu === 'skills' ? (
                      <>
                        <span>
                          <Sword />
                          普攻 (J)
                        </span>
                        <span>
                          <Flame />
                          Fire Burst (L)
                        </span>
                      </>
                    ) : (
                      <label>
                        <input
                          type="checkbox"
                          checked={showKeys}
                          onChange={(event) => setShowKeys(event.target.checked)}
                        />
                        顯示快捷鍵
                      </label>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
