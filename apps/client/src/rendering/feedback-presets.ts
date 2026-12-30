export const animationDefaults = {
  normal: { skin: 'default-gold', height: 30, initial: 0.75, peak: 1.2, final: 1, pop: 100, float: 50, lifetime: 800, fade: 200 },
  critical: { skin: 'critical-orange', height: 32, initial: 0.8, peak: 1.4, final: 1, pop: 120, float: 55, lifetime: 950, fade: 250 },
  received: { skin: 'received-purple', height: 24, initial: 0.9, peak: 1.1, final: 1, pop: 80, float: 20, lifetime: 750, fade: 200 },
  heal: { skin: 'heal-green', height: 24, initial: 0.85, peak: 1.15, final: 1, pop: 100, float: 50, lifetime: 900, fade: 250 },
}
export type FeedbackKind = keyof typeof animationDefaults
export function damageKind(hit: { kind: 'monster' | 'player'; critical: boolean }) {
  return hit.kind === 'player' ? 'received' : hit.critical ? 'critical' : 'normal'
}
export const playerHeadOffset = { x: -38, y: 21 } // World units from the top center, independent of facing.
export const stackDefaults = { spacingY: 18.9999999999999, jitter: 4, window: 250, transition: 85, limit: 8, overflowFade: 100 }
export const previewDefaults = { count: 5, interval: 40 }
export const referenceSize = 36
export const minSpacing = -2.5
export type AnimationPreset = typeof animationDefaults.normal
export const shakeDefaults = {
  normal: { x: 1, y: 0.6, duration: 80, frequency: 22, decay: 2 },
  critical: { x: 4, y: 4, duration: 150, frequency: 19, decay: 2 },
  heavy: { x: 6, y: 6, duration: 200, frequency: 17, decay: 2 },
  power: { x: 10, y: 10, duration: 250, frequency: 15, decay: 2 },
}
export const displayLimit = 100
export const maxShake = 10
export function constrainShake(delta: number, start: number, end: number, length: number) {
  return Math.max(Math.min(0, length - end), Math.min(Math.max(0, -start), delta))
}
export function createShake() {
  type Pulse = { preset: typeof shakeDefaults.normal; start: number; dx: number; dy: number }
  const pulses: Pulse[] = []
  return {
    enabled: true,
    intensity: 1,
    clear() {
      pulses.length = 0
    },
    hit(preset: Pulse['preset'], start: number, dx = 1, dy = 1) {
      if (!this.enabled) return
      if (pulses.length === 4) pulses.shift()
      pulses.push({ preset, start, dx, dy })
    },
    sample(now: number) {
      if (!this.enabled) this.clear()
      let x = 0,
        y = 0
      for (let i = pulses.length - 1; i >= 0; i--) {
        const pulse = pulses[i]
        if (!pulse) continue
        const { preset: p, start, dx, dy } = pulse
        const age = now - start
        if (age >= p.duration) {
          pulses.splice(i, 1)
          continue
        }
        const weight = this.intensity * (1 - age / p.duration) ** p.decay
        const phase = (age * p.frequency * Math.PI * 2) / 1000
        x += dx * p.x * Math.cos(phase) * weight
        y += dy * p.y * Math.cos(phase * 1.23 + 0.65) * weight
      }
      const clamp = (v: number) => Math.max(-maxShake, Math.min(maxShake, v))
      return { x: clamp(x), y: clamp(y) }
    },
  }
}
