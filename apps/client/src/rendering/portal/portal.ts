import { Container, MeshSimple, Sprite, Texture } from 'pixi.js'
import type { AssetCatalog } from '../assets/catalog'
import { loadTextureImage } from '../assets/texture-image'
import preset from './parameters.json'
import { portalProceduralTexture } from './portal-assets'
import type { PortalParameters } from './portal-model'
import { envelope, lineCenter, particlePhase, portalParametersSchema } from './portal-model'
const segments = 64
const parameters = portalParametersSchema.parse(preset)
function mesh(tex: Texture) {
  const vertices = new Float32Array((segments + 1) * 4),
    uvs = new Float32Array(vertices.length),
    indices = new Uint32Array(segments * 6)
  for (let i = 0; i <= segments; i++) {
    const j = i * 4
    uvs[j] = 0
    uvs[j + 1] = i / segments
    uvs[j + 2] = 1
    uvs[j + 3] = i / segments
    if (i < segments) {
      const b = i * 2
      indices.set([b, b + 1, b + 2, b + 1, b + 3, b + 2], i * 6)
    }
  }
  const m = new MeshSimple({ texture: tex, vertices, uvs, indices })
  m.autoUpdate = false
  m.geometry.batchMode = 'batch'
  m.blendMode = 'add'
  return m
}
/** Resource sharing: own textures once, instances release refs; owner dispose waits for last instance. */
export class PortalResources {
  private refs = 0
  private closing = false
  private disposed = false
  private constructor(
    readonly pillar: Texture,
    readonly ground: Texture,
    readonly line: Texture,
    readonly particle: Texture,
    private readonly dispose: () => void
  ) {}
  static async create(catalog: AssetCatalog, signal: AbortSignal) {
    const cleanup: Array<() => void> = []
    const dispose = () => {
      for (const release of cleanup.reverse()) release()
    }
    async function load(id: string) {
      const asset = catalog.effectImages?.[id]
      if (!asset) throw Error('Missing portal texture ' + id)
      const image = await loadTextureImage(asset, import.meta.env.BASE_URL, signal, 'linear')
      cleanup.push(() => image.destroy())
      const texture = new Texture({ source: image.source })
      cleanup.push(() => texture.destroy(false))
      return texture
    }
    function procedural(kind: 'line' | 'particle') {
      const texture = portalProceduralTexture(kind)
      cleanup.push(() => texture.destroy(true))
      return texture
    }
    try {
      const pillar = await load('portal-pillar')
      const ground = await load('portal-ground')
      signal.throwIfAborted()
      return new PortalResources(pillar, ground, procedural('line'), procedural('particle'), dispose)
    } catch (error) {
      dispose()
      throw error
    }
  }
  acquire() {
    if (this.closing) throw new Error('Portal resources closed')
    this.refs++
  }
  release() {
    if (this.refs <= 0) throw new Error('Unbalanced portal release')
    this.refs--
    this.finish()
  }
  destroy() {
    this.closing = true
    this.finish()
  }
  private finish() {
    if (this.closing && !this.refs && !this.disposed) {
      this.disposed = true
      this.dispose()
    }
  }
  get stats() {
    return { refs: this.refs, textures: this.disposed ? 0 : 4 }
  }
}
export class PortalEffect {
  readonly root = new Container()
  private readonly pillar: Sprite
  private readonly ground: Sprite
  private readonly lines: readonly [MeshSimple, MeshSimple]
  private readonly particles: Sprite[] = []
  private readonly p: PortalParameters = parameters
  private elapsed = 0
  private lineDistance = 0
  private particleDistance = 0
  private destroyed = false
  constructor(readonly resources: PortalResources) {
    resources.acquire()
    this.ground = new Sprite(resources.ground)
    this.pillar = new Sprite(resources.pillar)
    this.ground.anchor.set(0.5, 0.55)
    this.pillar.anchor.set(0.5, 0.92)
    this.ground.blendMode = this.pillar.blendMode = 'add'
    this.lines = [mesh(resources.line), mesh(resources.line)]
    this.root.addChild(this.ground, this.pillar, ...this.lines)
    for (let i = 0; i < this.p.particleCount; i++) {
      const s = new Sprite(resources.particle)
      s.anchor.set(0.5)
      s.blendMode = 'add'
      s.tint = this.p.color === '#ffffff' ? 0xcafaff : this.p.color
      this.particles.push(s)
      this.root.addChild(s)
    }
    const p = this.p
    // Only configuration changes can modify these transforms/opacity values.
    this.pillar.position.set(0, 0)
    this.pillar.width = p.pillarWidth
    this.pillar.height = p.pillarHeight
    this.pillar.alpha = p.pillarBrightness
    this.pillar.tint = p.color
    this.ground.position.set(0, 0)
    this.ground.width = p.groundWidth
    this.ground.height = p.groundHeight
    this.ground.alpha = p.groundBrightness
    this.ground.tint = p.color
    for (const l of this.lines) {
      l.alpha = p.lineBrightness
      l.tint = p.color === '#ffffff' ? 0xb8f6ff : p.color
    }
    this.draw()
  }
  /** Seconds; no frame-count dependence, no modulus/reset of the line's phase. */
  update(dt: number) {
    if (this.destroyed || !Number.isFinite(dt) || dt < 0) return
    this.elapsed += dt
    this.lineDistance += dt * this.p.lineSpeed
    this.particleDistance += dt * this.p.particleSpeed
    this.draw()
  }
  private draw() {
    const p = this.p,
      h = p.pillarHeight * 0.85
    for (const [j, m] of this.lines.entries()) {
      const side = j === 0 ? -1 : 1,
        v = m.vertices
      for (let i = 0; i <= segments; i++) {
        const u = i / segments,
          x = lineCenter(u, this.lineDistance, p, side),
          y = -u * h,
          half = 5.8 * (1 - 0.34 * u)
        const k = i * 4
        v[k] = x - half
        v[k + 1] = y
        v[k + 2] = x + half
        v[k + 3] = y
      }
      m.geometry.getBuffer('aPosition').update()
    }
    for (const [i, s] of this.particles.entries()) {
      const offset = (i * 0.61803398875 + 0.19) % 1,
        u = particlePhase(this.particleDistance, h, offset)
      const x = (((i * 7) % 17) / 16 - 0.5) * p.pillarWidth * 0.48 + Math.sin(i * 2.1 + u * 4) * 3
      s.position.set(x, -u * h)
      s.alpha = envelope(u) * 0.53
      s.width = s.height = 3.5 + (i % 3) * 1.25
    }
  }
  get snapshot() {
    return {
      elapsed: this.elapsed,
      lineDistance: this.lineDistance,
      particleDistance: this.particleDistance,
      pillar: [this.pillar.x, this.pillar.y, this.pillar.width, this.pillar.height, this.pillar.alpha, this.pillar.tint],
      ground: [this.ground.x, this.ground.y, this.ground.width, this.ground.height, this.ground.alpha, this.ground.tint],
      particles: this.p.particleCount,
      meshVertices: Array.from(this.lines[0].vertices),
      particleSamples: this.particles.slice(0, this.p.particleCount).map((s) => [s.x, s.y, s.alpha]),
    }
  }
  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this.root.removeFromParent()
    for (const line of this.lines) line.geometry.destroy(true)
    this.root.destroy({ children: true })
    this.resources.release()
  }
}
