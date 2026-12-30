import { drawDamageNumber, type DamageView } from './damage-number-view'
import { playerHeadOffset, stackDefaults, type FeedbackKind } from './feedback-presets'

export interface StackItem {
  view: DamageView
  x: number
  y: number
  key: string
  start: number
  from: number
  to: number
  changed: number
  retire: number
  base: number
  centerY: boolean
  jitter: number
}
export function createDamageStacks(config = stackDefaults) {
  const targets = new Map<string, StackItem[]>()
  function lift(item: StackItem, now: number) {
    const t = config.transition ? Math.min(1, Math.max(0, (now - item.changed) / config.transition)) : 1
    return item.from + (item.to - item.from) * t * (2 - t)
  }
  function remove(item: StackItem) {
    const stack = targets.get(item.key)
    if (!stack) return
    const i = stack.indexOf(item)
    if (i >= 0) stack.splice(i, 1)
    if (!stack.length) targets.delete(item.key)
  }
  return {
    remove,
    clear: () => targets.clear(),
    size: () => targets.size,
    push(view: DamageView, key: string, x: number, y: number, now: number, zoom?: number, kind: FeedbackKind = 'normal') {
      const centerY = kind === 'received' || kind === 'heal'
      if (centerY) {
        x += playerHeadOffset.x
        y += playerHeadOffset.y
      }
      const stack = targets.get(key) ?? []
      const last = stack.at(-1)
      const joined = last && now - last.start <= config.window
      const limit = Math.floor(config.limit)
      for (const [index, old] of stack.entries()) {
        if (old.retire !== Infinity) continue
        const depth = stack.length - index
        if (depth >= limit) {
          old.retire = now
          continue
        }
        // Within a burst advance by one line. Across a pause only clear the remaining visual overlap.
        const distance = joined
          ? config.spacingY
          : Math.max(0, config.spacingY - (old.view.preset.float * (now - old.start)) / old.view.preset.lifetime)
        old.from = lift(old, now)
        old.to += distance
        old.changed = now
        // Simultaneous results have no previously painted position.
        if (old.start === now) old.from = old.to
      }
      const jitter = last ? (last.jitter > 0 ? -config.jitter : config.jitter) : 0
      // Offset coincident target anchors once. Subsequent pushes never move a different stack.
      let base = last?.base ?? 0
      if (!last && zoom) {
        for (const other of targets.values()) {
          const near = other.at(-1)
          if (near && Math.abs(x - near.x) * zoom < config.spacingY && Math.abs((y - near.y) * zoom - base + near.base) < config.spacingY) {
            base = Math.min(base + config.spacingY, config.spacingY * 2)
          }
        }
      }
      const item = { view, key, x, y, centerY, base, start: now, from: 0, to: 0, changed: now, retire: Infinity, jitter }
      stack.push(item)
      targets.set(key, stack)
      return item
    },
    draw(item: StackItem, now: number, progress: number, zoom: number) {
      drawDamageNumber(item.view, item.x, item.y, progress, zoom, item.base + lift(item, now), item.jitter, item.centerY)
      if (item.retire !== Infinity) {
        item.view.alpha *= Math.max(0, 1 - (now - item.retire) / config.overflowFade)
      }
      item.view.visible = item.view.alpha > 0
    },
  }
}
