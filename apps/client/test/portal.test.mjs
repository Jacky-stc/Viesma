import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { describe, expect, it } from 'vitest'
import p from '../src/rendering/portal/parameters.json'
import { envelope, lineCenter, particlePhase, portalParametersSchema, portalProjectSchema } from '../src/rendering/portal/portal-model'
describe('continuous portal functions', () => {
  it('is frame-rate independent for 60 seconds', () => {
    const distance = (fps) => {
      let d = 0
      for (let i = 0; i < 60 * fps; i++) d += p.lineSpeed / fps
      return d
    }
    for (const fps of [30, 60, 120])
      for (const side of [-1, 1])
        for (let i = 0; i <= 64; i++)
          expect(lineCenter(i / 64, distance(fps), p, side)).toBeCloseTo(lineCenter(i / 64, 60 * p.lineSpeed, p, side), 8)
  })
  it('a constant phase crest travels upward at the specified speed', () => {
    const h = p.pillarHeight * 0.85,
      dt = 0.01
    for (const side of [-1, 1]) {
      const u = 0.3,
        d = 40,
        du = (p.lineSpeed * dt) / h
      const baseline = (v) => side * p.pillarWidth * (0.21 - 0.13 * v)
      expect(lineCenter(u, d, p, side) - baseline(u)).toBeCloseTo(lineCenter(u + du, d + p.lineSpeed * dt, p, side) - baseline(u + du), 10)
    }
  })
  it('has bounded per-frame lateral motion across arbitrary times and phase periods', () => {
    for (const fps of [30, 60, 120]) {
      const max = (((p.lineSway * 2 * Math.PI) / 105) * p.lineSpeed) / fps
      for (let i = 1; i < 60 * fps; i++)
        expect(
          Math.abs(lineCenter(0.5, (i * p.lineSpeed) / fps, p, -1) - lineCenter(0.5, ((i - 1) * p.lineSpeed) / fps, p, -1))
        ).toBeLessThanOrEqual(max + 1e-9)
    }
  })
  it('particle recycling is invisible at both ends and moves upward otherwise', () => {
    const h = p.pillarHeight * 0.85
    expect(envelope(0)).toBe(0)
    expect(envelope(1)).toBe(0)
    const before = particlePhase(h - 0.001, h, 0),
      after = particlePhase(h + 0.001, h, 0)
    expect(envelope(before)).toBeLessThan(1e-7)
    expect(envelope(after)).toBeLessThan(1e-7)
    expect(particlePhase(12, h, 0)).toBeGreaterThan(particlePhase(10, h, 0))
  })
  it('validates bounded controls and rejects unsupported project types', () => {
    expect(portalParametersSchema.safeParse(p).success).toBe(true)
    expect(portalParametersSchema.safeParse({ ...p, lineSpeed: -1 }).success).toBe(false)
    expect(portalParametersSchema.safeParse({ ...p, particleCount: 33 }).success).toBe(false)
    expect(portalProjectSchema.safeParse({ version: 1, kind: 'old' }).success).toBe(false)
  })
})

it('ships the approved export without changing parameters or PNG bytes', () => {
  const read = (name) => readFileSync(new URL('../../../content/assets/' + name, import.meta.url))
  const project = portalProjectSchema.parse(JSON.parse(read('portal/portal-effect.json').toString()))
  expect(p).toEqual(project.parameters)
  for (const key of ['pillar', 'ground'])
    expect(read('images/portal-' + key + '.png').equals(Buffer.from(project[key].processed.split(',')[1], 'base64'))).toBe(true)
})

it('uses seconds, keeps both sprites fixed and releases shared textures after the last effect', async () => {
  const { Texture, TextureSource } = await import('pixi.js')
  const { PortalResources, PortalEffect } = await import('../src/rendering/portal/portal')
  const textures = Array.from({ length: 4 }, () => new Texture({ source: new TextureSource({ width: 32, height: 32 }) }))
  const resources = new PortalResources(...textures, () => textures.forEach((t) => t.destroy(true)))
  const effects = [30, 60, 120].map((fps) => {
    const effect = new PortalEffect(resources)
    const initial = effect.snapshot
    for (let i = 0; i < fps * 60; i++) effect.update(1 / fps)
    const frame = effect.snapshot
    expect(frame.pillar).toEqual(initial.pillar)
    expect(frame.ground).toEqual(initial.ground)
    expect(frame.elapsed).toBeCloseTo(60, 8)
    expect(frame.lineDistance).toBeCloseTo(1380, 7)
    expect(frame.particleDistance).toBeCloseTo(2580, 7)
    expect(frame.particles).toBe(11)
    return effect
  })
  const reference = effects[0].snapshot
  resources.destroy()
  expect(resources.stats).toEqual({ refs: 3, textures: 4 })
  for (const effect of effects) {
    const { meshVertices, particleSamples } = effect.snapshot
    meshVertices.forEach((v, i) => expect(v).toBeCloseTo(reference.meshVertices[i], 4))
    particleSamples.flat().forEach((v, i) => expect(v).toBeCloseTo(reference.particleSamples.flat()[i], 5))
    effect.destroy()
    effect.destroy()
    expect(effect.root.destroyed).toBe(true)
  }
  expect(resources.stats).toEqual({ refs: 0, textures: 0 })
  expect(textures.every((t) => t.destroyed)).toBe(true)
})
