import type { Container } from 'pixi.js'
import { type DamagePool } from './damage-number-view'
import { createDamageStacks, type StackItem } from './damage-stack'
import {
  animationDefaults,
  minSpacing,
  previewDefaults,
  shakeDefaults,
  stackDefaults,
  type createShake,
  type FeedbackKind,
} from './feedback-presets'

export function mountFeedback(host: HTMLElement, layer: Container, pool: DamagePool, shake: ReturnType<typeof createShake>) {
  const panel = document.createElement('details')
  panel.style.cssText =
    'position:fixed;right:1rem;top:1rem;z-index:9999;background:#172235ee;color:white;padding:.65rem;font: .85rem sans-serif;max-height:85vh;overflow:auto;width:17rem'
  panel.innerHTML =
    '<summary>Combat Feedback</summary><input aria-label="Damage" value="1284" maxlength="17"><select aria-label="Preset"><option>normal</option><option>critical</option><option>received</option><option>heal</option></select><div></div>'
  function required<T>(element: T | null): T {
    if (!element) throw Error('Feedback panel unavailable')
    return element
  }
  const input = required(panel.querySelector('input'))
  const select = required(panel.querySelector('select'))
  const fields = required(panel.querySelector('div'))
  const enabled = shake.enabled
  let settings = defaults()
  function defaults() {
    return structuredClone({
      animation: animationDefaults,
      shake: shakeDefaults,
      stack: stackDefaults,
      multi: previewDefaults,
      spacing: Object.fromEntries(Object.values(animationDefaults).map((p) => [p.skin, -2])),
      group: false,
      intensity: 1,
      enabled,
    })
  }
  const current = () => select.value as FeedbackKind
  function refresh() {
    fields.replaceChildren()
    function field(label: string, value: number | boolean, update: (v: number) => void, min = 0, max = 60000) {
      const row = document.createElement('label')
      row.style.cssText = 'display:flex;justify-content:space-between;margin:.2rem'
      const control = document.createElement('input')
      control.ariaLabel = label
      control.type = typeof value === 'boolean' ? 'checkbox' : 'number'
      control.style.width = '5rem'
      control.min = String(min)
      control.max = String(max)
      control.step = 'any'
      control.value = String(value)
      control.checked = !!value
      control.oninput = () => {
        if (control.type === 'checkbox') update(+control.checked)
        else if (control.value && control.validity.valid) update(Math.min(60000, control.valueAsNumber))
      }
      row.append(label, control)
      fields.append(row)
    }
    const animation = settings.animation[current()]
    const skins = document.createElement('select')
    skins.ariaLabel = 'Damage Skin'
    for (const id of Object.keys(settings.spacing)) skins.add(new Option(id, id))
    skins.value = animation.skin
    skins.onchange = () => {
      animation.skin = skins.value
      refresh()
    }
    fields.append('Skin ', skins)

    for (const key of Object.keys(animation) as (keyof typeof animation)[])
      if (key !== 'skin')
        field(key, animation[key], (v) => {
          animation[key] = Math.max(0.01, v)
          if (key === 'height') sync('Overlap ratio', 1 - settings.stack.spacingY / animation.height)
        })
    field('Glyph spacing', settings.spacing[animation.skin] ?? -2, (v) => (settings.spacing[animation.skin] = v), minSpacing, 30)
    const s = settings.stack
    field(
      'Stack spacing Y',
      s.spacingY,
      (v) => {
        s.spacingY = v
        sync('Overlap ratio', 1 - v / animation.height)
      },
      1,
      100
    )
    field(
      'Overlap ratio',
      1 - s.spacingY / animation.height,
      (v) => {
        s.spacingY = Math.max(1, Math.min(100, animation.height * (1 - v)))
        sync('Stack spacing Y', s.spacingY)
      },
      -5,
      0.9
    )
    function sync(key: string, value: number) {
      const c = fields.querySelector<HTMLInputElement>('input[aria-label="' + key + '"]')
      if (c) c.value = String(value)
    }
    field('Horizontal jitter', s.jitter, (v) => (s.jitter = v), 0, 20)
    field('Stack window', s.window, (v) => (s.window = v))
    field('Transition ms', s.transition, (v) => (s.transition = v))
    field('Soft limit', s.limit, (v) => (s.limit = Math.floor(v)), 1, 20)
    field('Multi-hit count', settings.multi.count, (v) => (settings.multi.count = Math.floor(v)), 1, 20)
    field('Interval ms', settings.multi.interval, (v) => (settings.multi.interval = v))

    field('thousands', settings.group, (v) => (settings.group = !!v))
    const pulse = settings.shake[current() === 'critical' ? 'critical' : 'normal']
    for (const key of Object.keys(pulse) as (keyof typeof pulse)[]) field('shake ' + key, pulse[key], (v) => (pulse[key] = v))
    field('enabled', settings.enabled, (v) => (shake.enabled = settings.enabled = !!v))
    field('intensity', settings.intensity, (v) => (shake.intensity = settings.intensity = v))
  }
  select.onchange = refresh
  refresh()
  function button(title: string, click: () => void) {
    const b = document.createElement('button')
    b.textContent = title
    b.onclick = click
    panel.append(b)
  }
  type Positions = ReadonlyMap<string, { position: { x: number; y: number } }>
  let monsters: Positions | undefined
  let anchor = { x: 0, y: 0 }
  let stacks = createDamageStacks(settings.stack)
  const active: StackItem[] = []
  const pending: { kind: FeedbackKind; value: string; due: number; key: string; x: number; y: number }[] = []
  function clear() {
    for (const item of active) pool.release(item.view)
    active.length = 0
    pending.length = 0
    stacks.clear()
  }
  function preview(n: number, kind = current(), value = input.value, mode = 'single') {
    if (!/^(MISS|[+-]?\d{1,16})$/.test(value)) return
    clear()
    const start = performance.now(),
      stress = n >= 100
    const points =
      mode === 'targets' && monsters
        ? [...monsters.values()]
            .map((m) => m.position)
            .sort((a, b) => Math.hypot(a.x - anchor.x, a.y - anchor.y) - Math.hypot(b.x - anchor.x, b.y - anchor.y))
            .slice(0, 3)
        : []
    for (let i = 0; i < n; i++) {
      const target = mode === 'targets' ? i % 3 : 0
      const point = points[target]
      const x = point?.x ?? anchor.x + (stress ? ((i % 20) - 9.5) * 52 : mode === 'targets' ? (target - 1) * 180 : 0)
      const y = point ? point.y - 32 : anchor.y + (stress ? (Math.floor(i / 20) - Math.floor(n / 40)) * 22 : 0)
      pending.push({
        kind: mode === 'mixed' ? (i % 2 ? 'critical' : 'normal') : kind,
        value,
        due: start + (stress ? 0 : (mode === 'targets' ? Math.floor(i / 3) : i) * settings.multi.interval),
        key: String(stress ? i : target),
        x,
        y,
      })
    }
    if (!stress && (kind === 'normal' || kind === 'critical')) shake.hit(settings.shake[kind], start)
  }
  button('Normal', () => preview(1, 'normal'))
  button('Critical', () => preview(1, 'critical'))
  button('Received', () => preview(1, 'received'))
  button('Heal', () => preview(1, 'heal', input.value.replace(/^([0-9])/, '+$1')))
  button('Multi-hit', () => preview(settings.multi.count))
  button('Mixed', () => preview(settings.multi.count, 'normal', input.value, 'mixed'))
  button('Multiple targets', () => preview(settings.multi.count * 3, current(), input.value, 'targets'))
  button('MISS', () => preview(1, current(), 'MISS'))
  for (const n of [100, 300, 500]) button('Stress ' + n, () => preview(n))
  button('Shake', () => shake.hit(settings.shake[current() === 'critical' ? 'critical' : 'normal'], performance.now()))
  button('Reset defaults', () => {
    settings = defaults()
    stacks = createDamageStacks(settings.stack)
    shake.enabled = enabled
    shake.intensity = 1
    clear()
    shake.clear()
    refresh()
  })
  button('Export JSON', () => {
    const a = document.createElement('a')
    a.href = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(settings, null, 2))
    a.download = 'feedback.json'
    a.click()
  })
  const file = document.createElement('input')
  file.hidden = true
  panel.append(file)
  file.type = 'file'
  file.accept = '.json'
  const status = document.createElement('output')
  function valid(value: unknown, model: unknown): boolean {
    if (typeof model === 'object' && model !== null) {
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== Object.keys(model).length)
        return false
      return Object.entries(model).every(([k, v]) => valid((value as Record<string, unknown>)[k], v))
    }
    if (typeof model === 'string') return typeof value === 'string' && Object.hasOwn(settings.spacing, value)
    if (typeof model === 'number') return typeof value === 'number' && Number.isFinite(value) && value >= minSpacing && value <= 60000
    return typeof value === typeof model
  }
  file.onchange = async () => {
    try {
      const data: typeof settings = JSON.parse((await file.files?.[0]?.text()) ?? '')
      const s = data.stack
      if (
        !valid(data, defaults()) ||
        !Number.isInteger(data.multi.count) ||
        data.multi.count < 1 ||
        data.multi.count > 20 ||
        data.multi.interval < 0 ||
        !Number.isInteger(s.limit) ||
        s.limit < 1 ||
        s.limit > 20 ||
        s.spacingY < 1 ||
        s.spacingY > 100 ||
        s.jitter > 20 ||
        s.overflowFade <= 0 ||
        data.intensity < 0 ||
        Object.values(s).some((v) => v < 0) ||
        Object.values(data.animation).some((p) => Object.values(p).some((v) => typeof v === 'number' && v <= 0)) ||
        Object.values(data.shake).some((p) => Object.values(p).some((v) => v < 0))
      )
        throw Error()
      clear()
      settings = data
      stacks = createDamageStacks(s)
      shake.enabled = data.enabled
      shake.intensity = data.intensity
      refresh()
      status.textContent = 'Imported'
    } catch {
      status.textContent = 'Invalid preset'
    }
    file.value = ''
  }
  button('Import JSON', () => file.click())
  panel.append(status)
  document.body.append(panel)
  return {
    clear,
    draw(x: number, y: number, zoom: number, now: number, positions?: Positions) {
      monsters = positions
      anchor = { x, y }
      while (pending[0] && pending[0].due <= now) {
        const hit = pending.shift()
        if (!hit) break
        const preset = settings.animation[hit.kind]
        const view = pool.take(hit.value, preset, settings.spacing[preset.skin], settings.group)
        layer.addChild(view)
        active.push(stacks.push(view, hit.key, hit.x, hit.y, now, undefined, hit.kind))
      }
      for (let i = active.length - 1; i >= 0; i--) {
        const item = active[i]
        if (!item) continue
        const progress = (now - item.start) / item.view.preset.lifetime
        if (progress >= 1) {
          stacks.remove(item)
          pool.release(item.view)
          active.splice(i, 1)
        } else stacks.draw(item, now, progress, zoom)
      }
      host.dataset.feedback = JSON.stringify(pool.stats())
    },
    destroy() {
      clear()
      panel.remove()
      delete host.dataset.feedback
    },
  }
}
