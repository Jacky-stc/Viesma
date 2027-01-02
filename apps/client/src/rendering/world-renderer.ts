import type { WorldPoint } from '@viesma/domain'
import { initialMonsterAiBalance, slimeBody, type GuideDefinition, type NormalizedMap } from '@viesma/game-data'
import type { CombatDamage, GroundLootView } from '@viesma/protocol'
import { Application, Container, Graphics, type WebGLRenderer } from 'pixi.js'
import catalog from 'virtual:viesma-assets'
import { createAtlasScope } from './assets/atlas-scope'
import { indexSprites, visualIds } from './assets/catalog'
import { createAppearanceCatalog, defaultAppearance, resolveAppearanceLayers, resolveWeaponLayers } from './assets/character-appearance'
import { createBeginnerView, createMapSpriteView, createSharedMonsterView, type MonsterVisualFrame } from './assets/sprite-views'
import { followCamera, viewportScale, worldViewport, type ViewportSize } from './camera'
import { characterPreviewModes, defaultGameplayCharacter, diagnosticSpriteId, type CharacterPreviewRef } from './character-preview'
import { cavernLayers } from './crystal-cavern'
import { createCrystalViews, crystalPacks } from './crystal-monsters'
import { loadDamagePool } from './damage-number-view'
import { createDamageStacks, type StackItem } from './damage-stack'
import { experimentalMapParallax, forestForegroundBands, organicForestParallax } from './forest-parallax'
import { createForestTerrainView, type ForestRenderMode } from './forest-terrain'
import type { ParallaxLayer } from './parallax-layout'
import { createParallaxRenderer, type ParallaxStats } from './parallax-renderer'
import type { PlayerVisualFrame } from './player-view'
import { PortalEffect, PortalResources } from './portal/portal'
import { createSlimes } from './slimes'
import { createStaffFireImpactView, selectStaffImpactTargets, staffFireImpactSpriteId } from './staff-fire-impact'
import { drawCollisionOverlay, drawTerrain, worldColors } from './world-graphics'

import { animationDefaults, constrainShake, createShake, damageKind, maxShake, shakeDefaults } from './feedback-presets'
const sprites = indexSprites(catalog)

interface PlayerSize {
  readonly width: number
  readonly height: number
}

interface ParallaxPreviewView {
  readonly origin: WorldPoint
  readonly zoom: number
  readonly layers: readonly ParallaxLayer[]
  readonly mode: ForestRenderMode
  readonly showCollision: boolean
}

export interface WorldRenderer {
  prepareStaffCast(): void
  resetRoom(): void
  parallaxStats(): ParallaxStats | undefined
  terrainStats(): { readonly decodedBytes: number; readonly cells: number } | undefined
  render(
    frame: PlayerVisualFrame & {
      readonly map: NormalizedMap
      readonly guide?: GuideDefinition | undefined
      readonly peers?: ReadonlyMap<string, PlayerVisualFrame>
      readonly monsters?: ReadonlyMap<string, MonsterVisualFrame>
      readonly localId?: string
      readonly damage?: readonly (CombatDamage & { readonly progress: number })[]
      readonly damageVisualTick?: number
      readonly groundLoot?: ReadonlyMap<string, GroundLootView> | undefined
    },
    preview?: ParallaxPreviewView
  ): void
}

function drawLootIcon({ content }: GroundLootView) {
  const view = new Graphics()
  if (content.kind === 'currency') {
    view.circle(0, -9, 7).fill(0xffd166).stroke({ color: 0x7e4918, width: 2 })
    return view.circle(0, -9, 3).stroke({ color: 0x9b591d, width: 1 })
  }
  if (content.itemDefinitionId === 'hp_potion' || content.itemDefinitionId === 'mp_potion') {
    view
      .roundRect(-5, -15, 10, 13, 3)
      .fill(content.itemDefinitionId === 'hp_potion' ? 0xff697d : 0x75b8ff)
      .stroke({ color: 0x232948, width: 2 })
    return view.rect(-3, -18, 6, 4).fill(0xffe4b6)
  }
  return view.poly([0, -18, 8, -10, 0, -2, -8, -10]).fill(0xccf2bb).stroke({ color: 0x41634f, width: 2 })
}

export async function createWorldRenderer(
  host: HTMLElement,
  body: PlayerSize,
  signal: AbortSignal,
  {
    diagnostics = false,
    previewParallax = false,
    defaultForestMode = 'graybox',
    characterPreview,
  }: {
    readonly diagnostics?: boolean
    readonly previewParallax?: boolean
    readonly defaultForestMode?: ForestRenderMode
    readonly characterPreview?: CharacterPreviewRef | undefined
  } = {}
): Promise<WorldRenderer | undefined> {
  if (signal.aborted) return undefined
  const initialStaffRequest = characterPreview?.current.staffCast.playRequest
  const app = new Application<WebGLRenderer>()
  let observer: ResizeObserver | undefined
  let disposed = false
  let releaseAssets: (() => void) | undefined

  function dispose() {
    if (disposed) return
    disposed = true
    signal.removeEventListener('abort', dispose)
    observer?.disconnect()
    releaseAssets?.()
    if (app.renderer) app.destroy({ removeView: true }, { children: true, context: true })
    else app.stage.destroy()
  }

  try {
    let size: ViewportSize = { width: host.clientWidth, height: host.clientHeight }
    let resolution = Math.min(window.devicePixelRatio, 2)
    const initialSize = { width: Math.max(1, size.width), height: Math.max(1, size.height) }
    await app.init({
      ...initialSize,
      resolution,
      autoDensity: true,
      antialias: true,
      autoStart: false,
      sharedTicker: false,
      preference: ['webgl'],
      backgroundColor: worldColors.surround,
      eventMode: 'none',
      eventFeatures: { move: false, globalMove: false, click: false, wheel: false },
    })
    if (signal.aborted) {
      dispose()
      return undefined
    }

    const pool = await loadDamagePool(signal, catalog)
    releaseAssets = () => pool.destroy()
    if (signal.aborted) {
      dispose()
      return undefined
    }
    const resources = await PortalResources.create(catalog, signal)
    const portals: PortalEffect[] = []
    function clearPortals() {
      for (const portal of portals) portal.destroy()
      portals.length = 0
    }
    releaseAssets = () => {
      resources.destroy()
      pool.destroy()
    }
    if (signal.aborted) {
      dispose()
      return undefined
    }
    let previousTime = performance.now()
    const shake = createShake()
    shake.enabled = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const geometry = new Container()
    const actors = new Container()
    const experiment = import.meta.env.DEV ? new URLSearchParams(host.ownerDocument.location.search).get('parallax') : null
    const gameplayForestMode =
      experiment === null ? defaultForestMode : experiment === '1' ? 'organic' : experiment === 'rectangular' ? 'rectangular' : 'graybox'
    const parallax = (() => {
      if (!previewParallax && experiment !== null && gameplayForestMode === 'graybox') {
        return undefined
      }
      const { gl } = app.renderer
      const maxTextureSize: number = gl.getParameter(gl.MAX_TEXTURE_SIZE)
      const supported = catalog.experimentalParallax?.filter(({ width, height }) => width <= maxTextureSize && height <= maxTextureSize)
      return createParallaxRenderer(supported ?? [], import.meta.env.BASE_URL)
    })()
    const entityAssets = createAtlasScope(sprites, import.meta.env.BASE_URL)
    const characterAssets = createAtlasScope(sprites, import.meta.env.BASE_URL, undefined, 'linear')
    const idlePose = sprites.get(visualIds.beginnerIdle)?.sprite.idlePose
    const modularPose = sprites.get(visualIds.beginnerModular)?.sprite.modularIdlePose
    const attack = import.meta.env.DEV ? catalog.beginnerAttack : undefined
    const v2 = import.meta.env.DEV ? catalog.beginnerV2 : undefined
    const appearanceDiagnostics =
      import.meta.env.DEV &&
      characterPreview &&
      new URLSearchParams(host.ownerDocument.location.search).get('appearanceDiagnostics') === '1'
    const appearances = createAppearanceCatalog(catalog)
    const staffClip = catalog.staffCast
    const staffWeapon = staffClip && appearances.selectStaff(staffClip.weaponAppearanceId)
    const staffCast = staffClip && staffWeapon ? { clip: staffClip, weapon: staffWeapon } : undefined
    const peerParts = appearances?.select(defaultAppearance)
    const defaultPeerAppearance = peerParts && resolveAppearanceLayers(peerParts)
    let peerAppearance = defaultPeerAppearance
    let lastSelection: CharacterPreviewRef['current']['appearance'] | undefined
    let lastOverrides: CharacterPreviewRef['current']['appearanceOverrides'] | undefined
    let lastWeapon: CharacterPreviewRef['current']['weapon'] | undefined
    let weaponLayers: ReturnType<typeof resolveWeaponLayers>
    let localAppearance: typeof peerAppearance
    let localStaffAppearance: typeof peerAppearance
    let localAttackLayers: readonly NonNullable<typeof peerAppearance>[] | undefined
    let peerAttackLayers: typeof localAttackLayers
    let lastAttackOverrides: CharacterPreviewRef['current']['attack']['weapon'] | undefined
    const player = createBeginnerView(body, characterAssets, idlePose, modularPose, attack, staffCast, v2)
    player.cancelStaffCast(initialStaffRequest)
    const peers = new Container()
    const peerViews = new Map<string, ReturnType<typeof createBeginnerView>>()
    const monsters = new Container()
    const crystals = createCrystalViews(monsters, catalog)
    const slimes = createSlimes(monsters)
    const monsterViews = new Map<string, ReturnType<typeof createSharedMonsterView>>()
    const damageLayer = new Container()
    const damageViews = new Map<number, StackItem>()
    const stacks = createDamageStacks()
    const debug =
      import.meta.env.DEV && new URLSearchParams(location.search).has('feedback')
        ? (await import('./feedback-panel')).mountFeedback(host, damageLayer, pool, shake)
        : undefined
    if (signal.aborted) {
      debug?.destroy()
      dispose()
      return undefined
    }
    const impactAsset = sprites.get(staffFireImpactSpriteId)?.sprite
    const fireImpact = impactAsset && createStaffFireImpactView(entityAssets, impactAsset)
    const previewImpact =
      import.meta.env.DEV && impactAsset && staffCast && createStaffFireImpactView(entityAssets, impactAsset, damageLayer, pool)
    const lootLayer = new Container()
    let visibleLoot: ReadonlyMap<string, GroundLootView> | undefined
    let mapSprites: ReturnType<typeof createMapSpriteView> | undefined
    let mapTerrain: ReturnType<typeof createForestTerrainView> | undefined
    let collisionOverlay: Graphics | undefined
    function prepareStaffCast() {
      if (!staffCast) return
      characterAssets.prepare(staffCast.clip.frames[0].body.spriteId, true)
      characterAssets.prepare(staffCast.weapon.spriteId, true)
      characterAssets.prepare('staff-flame-01', true)
    }
    function clearStaffPreview() {
      if (previewImpact) previewImpact.clear()
      const wasPlaying = player.staffCastPlaying
      player.cancelStaffCast(characterPreview?.current.staffCast.playRequest)
      if (wasPlaying) characterPreview?.onStaffCastPlayingChange?.(false)
      if (appearanceDiagnostics) delete host.dataset.staffFireImpact
    }
    function clearRoomSprites() {
      crystals.clear()
      slimes.clear()
      clearStaffPreview()
      fireImpact?.clear()
      for (const view of peerViews.values()) view.root.destroy({ children: true, context: true })
      for (const view of monsterViews.values()) view.root.destroy()
      for (const { view } of damageViews.values()) pool.release(view)
      shake.clear()
      app.stage.position.set(0)
      debug?.clear()
      peerViews.clear()
      monsterViews.clear()
      damageViews.clear()
      stacks.clear()
      for (const view of lootLayer.removeChildren()) view.destroy({ context: true })
      visibleLoot = undefined
      if (diagnostics) {
        delete host.dataset.groundLootSprites
        delete host.dataset.combatCasts
        delete host.dataset.combatFireImpact
      }
    }
    releaseAssets = () => {
      clearPortals()
      resources.destroy()
      mapSprites?.destroy()
      mapTerrain?.destroy()
      if (parallax) {
        parallax.destroy()
        delete host.dataset.parallaxLayers
        delete host.dataset.parallaxTextures
        delete host.dataset.terrainCells
      }
      player.root.destroy({ children: true, context: true })
      clearRoomSprites()
      fireImpact?.destroy()
      if (previewImpact) previewImpact.destroy()
      peers.destroy({ children: true, context: true })
      monsters.destroy({ children: true })
      debug?.destroy()
      pool.destroy()
      damageLayer.destroy({ children: true })
      lootLayer.destroy({ children: true })
      if (diagnostics) {
        delete host.dataset.monsterSprites
        delete host.dataset.peerSprites
        delete host.dataset.combatDamageSprites
        delete host.dataset.combatDamageLabels
      }
      characterAssets?.destroy()
      if (import.meta.env.DEV) delete host.dataset.paperDollOrder
      if (import.meta.env.DEV) delete host.dataset.staffDiagnostics
      if (appearanceDiagnostics) delete host.dataset.appearance
      entityAssets.destroy()
    }
    actors.addChild(monsters, peers, player.root, lootLayer)
    if (fireImpact) actors.addChild(fireImpact.root)
    if (previewImpact) actors.addChild(previewImpact.root)
    actors.addChild(damageLayer)
    if (parallax) app.stage.addChild(parallax.background, geometry, parallax.foreground, actors)
    else app.stage.addChild(geometry, actors)

    app.canvas.setAttribute('role', 'img')
    app.canvas.setAttribute('aria-label', 'Beginner 平台場景')
    host.appendChild(app.canvas)
    const readout = host.parentElement?.querySelector<HTMLElement>('.gameplay-readout')
    let hudHeight = readout?.offsetHeight ?? 0
    observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === host) size = { width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) }
        else hudHeight = readout?.offsetHeight ?? 0
      }
    })
    observer.observe(host)
    if (readout) observer.observe(readout)
    signal.addEventListener('abort', dispose, { once: true })

    let renderedSize: ViewportSize = initialSize
    let activeMap: NormalizedMap | undefined
    let activeForestMode: ForestRenderMode = 'graybox'
    let mapGraphics: Graphics | undefined
    let foregroundBands: ReturnType<typeof forestForegroundBands>
    let cavernTextures = 0
    let cavern: ReturnType<typeof cavernLayers> | undefined
    let hasParallaxBackdrop = false
    let hasTerrainArt = false
    return {
      prepareStaffCast,
      resetRoom: clearRoomSprites,
      parallaxStats: () => parallax?.stats(),
      terrainStats: () => mapTerrain?.stats(),
      render(frame, preview) {
        if (disposed || size.width < 1 || size.height < 1) return
        const character = (import.meta.env.DEV ? characterPreview?.current : undefined) ?? defaultGameplayCharacter
        const useAttack = character?.mode === 'paper-doll' && character.pose === 'attack' && attack
        const useStaffCast = character?.mode === 'paper-doll' && character.pose === 'staff-cast' && staffCast
        if (useStaffCast && previewImpact) previewImpact.prepare()
        const characterSpriteId = character && characterPreviewModes[character.mode].spriteId
        if (characterSpriteId) characterAssets?.prepare(characterSpriteId)
        if (character?.mode === 'animated-base-body' || character?.mode === 'paper-doll')
          characterAssets?.prepare(visualIds.beginnerBaseBody)
        if (character?.mode === 'paper-doll' && appearances) {
          if (character.showDiagnosticLayers && !useAttack) characterAssets?.prepare(diagnosticSpriteId, true)
          const weaponChanged = lastWeapon !== character.weapon
          if (weaponChanged) {
            lastWeapon = character.weapon
            weaponLayers = resolveWeaponLayers(appearances.selectWeapon(lastWeapon.id), lastWeapon)
            peerAppearance = { ...defaultPeerAppearance, ...weaponLayers }
          }
          if (useAttack) {
            const first = useAttack[0]
            if (first) characterAssets?.prepare(first.baseSpriteId, true)
            const part = appearances.selectWeapon(character.weapon.id)
            if (part) characterAssets?.prepare(part.spriteId, true)
            if (
              weaponChanged ||
              lastAttackOverrides !== character.attack.weapon ||
              lastSelection !== character.appearance ||
              lastOverrides !== character.appearanceOverrides ||
              !localAttackLayers
            ) {
              lastAttackOverrides = character.attack.weapon
              const local = resolveAppearanceLayers(appearances.select(character.appearance), character.appearanceOverrides)
              localAttackLayers = useAttack.map((pose) => {
                const overrides = character.attack.weapon.get(pose.index)
                const { lengthWorldUnits, slot, ...calibration } = pose.weaponCalibration
                return {
                  ...local,
                  ...resolveWeaponLayers(part, {
                    ...character.weapon,
                    lengthWorldUnits: overrides?.lengthWorldUnits ?? lengthWorldUnits,
                    slot: overrides?.slot ?? slot,
                    calibration: overrides?.calibration ?? calibration,
                  }),
                }
              })
              peerAttackLayers = useAttack.map(({ weaponCalibration: { lengthWorldUnits, slot, ...calibration } }) => ({
                ...defaultPeerAppearance,
                ...resolveWeaponLayers(part, { ...character.weapon, lengthWorldUnits, slot, calibration }),
              }))
            }
          } else localAttackLayers = peerAttackLayers = undefined
          if (weaponChanged || lastSelection !== character.appearance || lastOverrides !== character.appearanceOverrides) {
            lastSelection = character.appearance
            lastOverrides = character.appearanceOverrides
            localStaffAppearance = resolveAppearanceLayers(appearances.select(lastSelection), lastOverrides)
            localAppearance = {
              ...localStaffAppearance,
              ...weaponLayers,
            }
          }
        }
        const { map } = frame
        const mapChanged = map !== activeMap
        const forestMode = map.id === 'm1' && parallax ? (preview?.mode ?? gameplayForestMode) : 'graybox'
        const modeChanged = forestMode !== activeForestMode
        if (mapChanged) {
          if (activeMap) clearRoomSprites()
          if (frame.peers && map.id !== 'village') {
            prepareStaffCast()
            fireImpact?.prepare()
          }
          mapSprites?.destroy()
          mapSprites = undefined
          collisionOverlay?.destroy({ context: true })
          collisionOverlay = undefined
          if (!frame.peers || frame.guide) {
            mapSprites = createMapSpriteView(map, createAtlasScope(sprites, import.meta.env.BASE_URL), body, frame.guide?.npc, !frame.peers)
            actors.addChildAt(mapSprites.root, 0)
          }
          clearPortals()
          for (const { bounds } of map.portals) {
            const effect = new PortalEffect(resources)
            effect.root.position.set(bounds.origin.x + bounds.width / 2, bounds.origin.y + bounds.height)
            geometry.addChild(effect.root)
            portals.push(effect)
          }
          activeMap = map
          cavern = map.id === 'm4' && parallax ? cavernLayers(map) : undefined
          cavernTextures = new Set(cavern?.map((l) => l.assetId)).size
          if (!cavern && gameplayForestMode === 'graybox') {
            delete host.dataset.parallaxTextures
            delete host.dataset.parallaxLayers
            delete host.dataset.terrainCells
          }
        }
        if (mapChanged || modeChanged) {
          mapTerrain?.destroy()
          mapTerrain = undefined
          activeForestMode = forestMode
          foregroundBands = forestMode === 'rectangular' ? forestForegroundBands(map) : undefined
          if (forestMode !== 'graybox') {
            const assets = createAtlasScope(sprites, import.meta.env.BASE_URL, undefined, forestMode === 'organic' ? 'linear' : 'nearest')
            mapTerrain = createForestTerrainView(map, assets, forestMode)
            geometry.addChildAt(mapTerrain.root, 0)
          }
        }
        const nextResolution = Math.min(window.devicePixelRatio, 2)
        if (size.width !== renderedSize.width || size.height !== renderedSize.height || nextResolution !== resolution) {
          app.renderer.resize(size.width, size.height, nextResolution)
          renderedSize = size
          resolution = nextResolution
        }

        const target = { x: frame.position.x + body.width / 2, y: frame.position.y + body.height / 2 }
        const viewport = worldViewport(size, hudHeight)
        const camera =
          preview && parallax
            ? { origin: preview.origin, scale: viewportScale(viewport) * preview.zoom }
            : followCamera(target, map.bounds, viewport)
        let backdrop = false
        let terrainArt = mapTerrain?.prepare() === true
        if (mapTerrain) mapTerrain.root.visible = terrainArt
        if (parallax) {
          const layers =
            forestMode === 'graybox'
              ? undefined
              : (preview?.layers ?? (forestMode === 'organic' ? organicForestParallax : experimentalMapParallax.get(map.id)))
          parallax.setLayers(cavern ?? layers, foregroundBands)
          backdrop = parallax.render(map.bounds, camera, viewport, preview ? 0 : maxShake)
          if (cavern) terrainArt = parallax.stats().loaded === cavernTextures
          if (!preview && (cavern || gameplayForestMode !== 'graybox')) {
            const { displayObjects, loaded } = parallax.stats()
            if (host.dataset.parallaxLayers !== String(displayObjects)) host.dataset.parallaxLayers = String(displayObjects)
            if (host.dataset.parallaxTextures !== String(loaded)) host.dataset.parallaxTextures = String(loaded)
            const terrainCells = String(mapTerrain?.stats().cells ?? 0)
            if (host.dataset.terrainCells !== terrainCells) host.dataset.terrainCells = terrainCells
          }
        }
        if (mapChanged || modeChanged || backdrop !== hasParallaxBackdrop || terrainArt !== hasTerrainArt) {
          hasParallaxBackdrop = backdrop
          hasTerrainArt = terrainArt
          mapGraphics?.destroy({ context: true })
          mapGraphics = drawTerrain(map, {
            showBackdrop: !backdrop,
            showGraybox: !terrainArt,
            showBoundary: (!cavern && forestMode !== 'organic') || !terrainArt,
          })
          geometry.addChildAt(mapGraphics, 0)
        }
        if (parallax && preview?.showCollision && !collisionOverlay) {
          collisionOverlay = drawCollisionOverlay(map)
          geometry.addChild(collisionOverlay)
        }
        if (collisionOverlay) collisionOverlay.visible = preview?.showCollision === true
        const sceneX = -camera.origin.x * camera.scale
        const sceneY = -camera.origin.y * camera.scale
        geometry.scale.set(camera.scale)
        geometry.position.set(sceneX, sceneY)
        actors.scale.set(camera.scale)
        actors.position.set(sceneX, sceneY)
        mapSprites?.draw(frame.visualTick)
        if (visibleLoot !== frame.groundLoot) {
          visibleLoot = frame.groundLoot
          for (const view of lootLayer.removeChildren()) view.destroy({ context: true })
          const stacks = new Map<string, number>()
          for (const item of visibleLoot?.values() ?? []) {
            const { x, y } = item.position
            const anchor = `${x},${y}`
            const index = stacks.get(anchor) ?? 0
            stacks.set(anchor, index + 1)
            const view = drawLootIcon(item)
            view.position.set(x, y - index * 16)
            lootLayer.addChild(view)
          }
          if (diagnostics) host.dataset.groundLootSprites = String(lootLayer.children.length)
        }
        const now = performance.now()
        const seconds = (now - previousTime) / 1000
        for (const portal of portals) portal.update(seconds)
        previousTime = now
        const damageIds = new Set(frame.damage?.map((hit) => hit.id))
        for (const [id, view] of damageViews) {
          if (damageIds.has(id)) continue
          stacks.remove(view)
          pool.release(view.view)
          damageViews.delete(id)
        }
        const hurtMonsters = new Set<string>()
        for (const hit of frame.damage ?? []) {
          if (
            hit.kind === 'monster' &&
            frame.monsters?.get(hit.targetId)?.generation === hit.generation &&
            hit.progress * animationDefaults[damageKind(hit)].lifetime < initialMonsterAiBalance.hitStunMs
          )
            hurtMonsters.add(hit.targetId)
          let entry = damageViews.get(hit.id)
          if (!entry) {
            const type = damageKind(hit)
            const view = pool.take(String(hit.amount), animationDefaults[type])
            const key = JSON.stringify([hit.kind, hit.targetId, hit.kind === 'monster' ? hit.generation : hit.lifeStartedTick])
            const monster = frame.monsters?.get(hit.targetId)
            const height =
              monster && monster.generation === (hit.kind === 'monster' ? hit.generation : undefined)
                ? monster.archetypeId === 'slime'
                  ? slimeBody.height
                  : (crystalPacks.get(monster.archetypeId)?.height ?? sprites.get(monster.archetypeId)?.sprite.renderHeight)
                : undefined
            const y = hit.kind === 'monster' ? hit.y - (height ?? 32) : hit.y + body.height - character.height
            const x = hit.x + (hit.kind === 'player' ? body.width / 2 : 0)
            entry = stacks.push(view, key, x, y, now, camera.scale, type)
            damageViews.set(hit.id, entry)
            if (
              frame.localId &&
              (hit.kind === 'player' ? hit.targetId : hit.attackerId) === frame.localId &&
              (hit.critical || hit.kind === 'player' || hit.attackKind === 'fire-burst')
            )
              shake.hit(shakeDefaults[hit.critical ? 'critical' : 'normal'], now, hit.x < target.x ? -1 : 1)
            damageLayer.addChild(view)
            if (hit.kind === 'monster' && hit.attackKind === 'fire-burst' && frame.damageVisualTick !== undefined) {
              fireImpact?.spawnHit(hit, frame.damageVisualTick)
            }
          }
        }
        for (const hit of frame.damage ?? []) {
          const item = damageViews.get(hit.id)
          if (item) stacks.draw(item, now, hit.progress, camera.scale)
        }
        if (diagnostics && frame.damage) {
          const visibleDamage = [...damageViews.keys()].join(',')
          const damageLabels = [...damageViews].map(([id, view]) => `${id}:${view.view.text}`).join(',')
          if (host.dataset.combatDamageSprites !== visibleDamage) host.dataset.combatDamageSprites = visibleDamage
          if (host.dataset.combatDamageLabels !== damageLabels) host.dataset.combatDamageLabels = damageLabels
        }
        if (frame.damageVisualTick !== undefined) fireImpact?.draw(frame.damageVisualTick, frame.monsters)
        if (diagnostics) {
          const impacts = JSON.stringify(fireImpact?.diagnostics() ?? [])
          if (host.dataset.combatFireImpact !== impacts) host.dataset.combatFireImpact = impacts
        }
        crystals.update(frame.monsters ?? mapSprites?.previewMonsters, seconds)
        for (const [id, view] of monsterViews) {
          const kind = frame.monsters?.get(id)?.archetypeId
          if (!kind || kind === 'slime' || crystalPacks.has(kind)) {
            view.root.destroy()
            monsterViews.delete(id)
          }
        }
        if (frame.monsters) {
          const visibleIds: string[] | undefined = diagnostics ? [] : undefined
          for (const [id, monster] of frame.monsters) {
            if (monster.archetypeId === 'slime') {
              if (slimes.draw(id, monster, frame)) visibleIds?.push(id)
              continue
            }
            if (crystalPacks.has(monster.archetypeId)) {
              if (crystals.draw(id, monster, frame)) visibleIds?.push(id)
              continue
            }
            let view = monsterViews.get(id)
            if (!view) {
              view = createSharedMonsterView(entityAssets)
              monsterViews.set(id, view)
              monsters.addChild(view.root)
            }
            if (view.draw(monster, hurtMonsters.has(id))) visibleIds?.push(id)
          }
          if (visibleIds) {
            const spriteIds = visibleIds.join(',')
            if (host.dataset.monsterSprites !== spriteIds) host.dataset.monsterSprites = spriteIds
          }
        }
        const previewMonsters = mapSprites?.previewMonsters
        if (!frame.monsters && previewMonsters) {
          for (const [id, monster] of previewMonsters) {
            if (monster.archetypeId === 'slime') slimes.draw(id, monster, frame)
            else crystals.draw(id, monster, frame)
          }
        }
        slimes.update(frame.monsters ?? previewMonsters, seconds, {
          ...camera.origin,
          width: viewport.width / camera.scale,
          height: viewport.height / camera.scale,
          zoom: camera.scale,
        })
        for (const [id, view] of peerViews) {
          if (!frame.peers?.has(id)) {
            view.root.destroy({ children: true, context: true })
            peerViews.delete(id)
          }
        }
        const localPose = Boolean(useStaffCast || (useAttack && character.attack.playback !== 'gameplay'))
        const peerPreview =
          character && (character.showDiagnosticLayers || localPose)
            ? {
                ...character,
                showDiagnosticLayers: false,
                ...(localPose && { pose: 'idle' as const }),
              }
            : character
        for (const [id, peer] of frame.peers ?? []) {
          let view = peerViews.get(id)
          if (!view) {
            view = createBeginnerView(body, characterAssets, idlePose, modularPose, attack, staffCast, v2)
            peerViews.set(id, view)
            peers.addChild(view.root)
          }
          const peerCasting = peer.attackKind === 'fire-burst'
          view.draw(
            peer,
            peerCasting ? defaultGameplayCharacter : peerPreview,
            peer.facing,
            peerAppearance,
            undefined,
            undefined,
            peerAttackLayers
          )
        }
        if (diagnostics && frame.peers) {
          const spriteCount = String(peerViews.size)
          if (host.dataset.peerSprites !== spriteCount) host.dataset.peerSprites = spriteCount
        }
        const clothingId = useAttack ? null : (character?.clothingId ?? null)
        const wasStaffCastPlaying = player.staffCastPlaying
        const gameplayCast = frame.attackKind === 'fire-burst' && !wasStaffCastPlaying
        const facing = !gameplayCast && character.facing !== 'gameplay' ? character.facing : frame.facing
        const staffImpact = player.draw(
          frame,
          gameplayCast ? defaultGameplayCharacter : character,
          facing,
          gameplayCast ? (localStaffAppearance ?? defaultPeerAppearance) : useStaffCast ? localStaffAppearance : localAppearance,
          appearances?.selectClothing(clothingId),
          clothingId === null ? undefined : character?.clothingCalibrations.get(clothingId),
          localAttackLayers
        )
        if (wasStaffCastPlaying !== player.staffCastPlaying) {
          characterPreview?.onStaffCastPlayingChange?.(player.staffCastPlaying)
        }
        if (previewImpact) {
          const previewMonsters = frame.monsters ?? mapSprites?.previewMonsters
          if (staffImpact) {
            const targets = selectStaffImpactTargets(target, facing, previewMonsters, map.colliders)
            previewImpact.spawnPreview(targets, frame.visualTick)
          }
          previewImpact.draw(frame.visualTick, previewMonsters, camera.scale)
          if (appearanceDiagnostics) {
            const impacts = previewImpact.diagnostics()
            if (impacts.length === 0) delete host.dataset.staffFireImpact
            else {
              const sample = JSON.stringify(impacts)
              if (host.dataset.staffFireImpact !== sample) host.dataset.staffFireImpact = sample
            }
          }
        }
        if (diagnostics && frame.peers) {
          const casts = JSON.stringify({
            local: gameplayCast ? player.staffDiagnostics : undefined,
            remote: [...peerViews].flatMap(([id, view]) => {
              const staff = frame.peers?.get(id)?.attackKind === 'fire-burst' ? view.staffDiagnostics : undefined
              return staff ? [{ id, ...staff }] : []
            }),
          })
          if (host.dataset.combatCasts !== casts) host.dataset.combatCasts = casts
        }
        const staff = useStaffCast || gameplayCast ? player.staffDiagnostics : undefined
        if (appearanceDiagnostics) {
          const sample = JSON.stringify({
            mode: character?.mode,
            frontHairTextureAvailable: Boolean(peerParts?.frontHair && characterAssets?.textureAt(peerParts.frontHair.spriteId, 'idle', 0)),
            backHairTextureAvailable: Boolean(peerParts?.backHair && characterAssets?.textureAt(peerParts.backHair.spriteId, 'idle', 0)),
            faceTextureAvailable: Boolean(peerParts?.face && characterAssets?.textureAt(peerParts.face.spriteId, 'idle', 0)),
            local: player.appearance,
            ...(staff && { staff }),
            remote: [...peerViews.values()].map((view) => view.appearance),
          })
          if (host.dataset.appearance !== sample) host.dataset.appearance = sample
        }
        if (import.meta.env.DEV && characterPreview) {
          const staffStatus =
            useStaffCast && character.staffCast.showAnchors
              ? staff?.castOrigin
                ? [
                    `${staff.label} · ${staff.lengthWorldUnits} WU`,
                    `Cast Origin (WU)  ${staff.castOrigin.x.toFixed(2)}, ${staff.castOrigin.y.toFixed(2)}`,
                    staff.groundPenetration > 0 ? `長杖低於腳底基準 ${staff.groundPenetration.toFixed(2)} WU` : '長杖高於或貼齊腳底基準',
                  ].join('\n')
                : (staff?.label ?? '正在載入 Staff Cast…')
              : undefined
          if (staffStatus !== host.dataset.staffDiagnostics) {
            if (staffStatus === undefined) delete host.dataset.staffDiagnostics
            else host.dataset.staffDiagnostics = staffStatus
          }
          const order = character?.mode === 'paper-doll' && character.showLayerOrder ? player.layerOrder : undefined
          if (order !== host.dataset.paperDollOrder) {
            if (order === undefined) delete host.dataset.paperDollOrder
            else host.dataset.paperDollOrder = order
          }
        }
        debug?.draw(
          target.x,
          frame.position.y + body.height - character.height,
          camera.scale,
          now,
          frame.monsters ?? mapSprites?.previewMonsters
        )
        const offset = shake.sample(now)
        const left = sceneX + map.bounds.origin.x * camera.scale,
          top = sceneY + map.bounds.origin.y * camera.scale
        app.stage.position.set(
          constrainShake(offset.x, left, left + map.bounds.width * camera.scale, viewport.width),
          constrainShake(offset.y, top, top + map.bounds.height * camera.scale, viewport.height)
        )
        app.render()
      },
    }
  } catch (error) {
    dispose()
    if (signal.aborted) return undefined
    throw error
  }
}
