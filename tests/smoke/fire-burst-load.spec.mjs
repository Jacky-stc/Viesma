import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { startBrowserFixtureServer } from '../../apps/server/test/browser-fixture-server.mjs'
import { inputFrameMessage, movementCheckpointMessage, PROTOCOL_VERSION } from '../../packages/protocol/dist/index.js'
import { installAtlasAudit, readAtlasAudit } from './atlas-audit.mjs'
import { routeFixtureTravel } from './fixture-room-routes.mjs'

const atlases = { '894x796': 'cast', '325x76': 'staff', '512x128': 'flame', '1536x256': 'impact' }
const hardware = process.env.VIESMA_SMOKE_HARDWARE === '1'
const sustained = process.env.VIESMA_FIRE_BURST_FRAME_TRENDS === '1'
test.skip(process.env.VIESMA_FIRE_BURST_LOAD !== '1', 'Run the populated-room profile in an isolated browser session')
test.use({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1,
})

async function installPerformanceAudit(page) {
  await page.addInitScript(() => {
    const nativeRaf = globalThis.requestAnimationFrame.bind(globalThis)
    const draws = new WeakMap()
    let totalDraws = 0
    let samples
    globalThis.requestAnimationFrame = (callback) =>
      nativeRaf((now) => {
        const begin = globalThis.performance.now()
        const before = totalDraws
        callback(now)
        if (samples) {
          const duration = globalThis.performance.now() - begin
          samples.callbacks.push(duration)
          if (totalDraws !== before) samples.submittingFrames.push(duration)
        }
      })
    const prototype = globalThis.WebGL2RenderingContext.prototype
    for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const original = prototype[method]
      prototype[method] = function (...args) {
        totalDraws++
        draws.set(this, (draws.get(this) ?? 0) + 1)
        return original.apply(this, args)
      }
    }
    globalThis.fireBurstPerf = {
      nativeRaf,
      begin: () => (samples = { callbacks: [], submittingFrames: [] }),
      finish() {
        const timings = samples
        samples = undefined
        return timings
      },
      draws: (gl) => draws.get(gl) ?? 0,
    }
  })
}

async function collectFrames(host, duration) {
  return host.evaluate((element, duration) => {
    const canvas = element.querySelector('canvas')
    const gl = canvas.getContext('webgl2')
    const extension = gl?.getExtension('WEBGL_debug_renderer_info')
    const gpu = gl && gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
    const audit = globalThis.fireBurstPerf
    return new Promise((resolve) => {
      const intervals = []
      const windows = []
      const starts = new Map()
      const positions = new Map()
      const amounts = new Map()
      let visible = new Set()
      let peakImpacts = 0
      let peakLabels = 0
      let peakCasters = 0
      let maxOnOneTarget = 0
      let impactAfterRecovery = false
      let duplicateInFrame = false
      let start
      let previous
      let firstDraws
      function distribution(values) {
        values.sort((a, b) => a - b)
        const percentile = (p) => values[Math.ceil(values.length * p) - 1]
        return { count: values.length, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: values.at(-1) }
      }
      function sample(now) {
        if (start === undefined) {
          start = now
          firstDraws = audit.draws(gl)
          audit.begin()
        }
        const windowIndex = Math.floor((now - start) / 3000)
        const window = (windows[windowIndex] ??= { intervals: [], peakImpacts: 0 })
        if (previous !== undefined) {
          intervals.push(now - previous)
          window.intervals.push(now - previous)
        }
        previous = now
        const { combatFireImpact, combatCasts, combatDamageLabels } = element.dataset
        const impacts = JSON.parse(combatFireImpact ?? '[]').filter(({ frame }) => frame !== null)
        const casts = JSON.parse(combatCasts ?? '{}')
        const labels = (combatDamageLabels ?? '').split(',').filter(Boolean)
        const casters = (casts.remote?.length ?? 0) + Number(!!casts.local)
        peakImpacts = Math.max(peakImpacts, impacts.length)
        window.peakImpacts = Math.max(window.peakImpacts, impacts.length)
        peakLabels = Math.max(peakLabels, labels.length)
        peakCasters = Math.max(peakCasters, casters)
        impactAfterRecovery ||= casters === 0 && impacts.length > 0
        const next = new Set()
        const targets = new Map()
        for (const { id, targetId, x, y } of impacts) {
          if (!visible.has(id)) starts.set(id, (starts.get(id) ?? 0) + 1)
          if (next.has(id)) duplicateInFrame = true
          next.add(id)
          const points = positions.get(id) ?? new Set()
          points.add(`${x},${y}`)
          positions.set(id, points)
          targets.set(targetId, (targets.get(targetId) ?? 0) + 1)
        }
        maxOnOneTarget = Math.max(maxOnOneTarget, ...targets.values())
        for (const label of labels) {
          const split = label.lastIndexOf(':')
          amounts.set(label.slice(0, split), Number(label.slice(split + 1)))
        }
        visible = next
        if (now - start < duration) return audit.nativeRaf(sample)
        const timings = audit.finish()
        resolve({
          gpu,
          viewport: { width: globalThis.innerWidth, height: globalThis.innerHeight, dpr: globalThis.devicePixelRatio },
          canvas: { width: canvas.width, height: canvas.height },
          fps: (intervals.length * 1000) / (now - start),
          frameMs: distribution(intervals),
          rafCallbackMs: distribution(timings.callbacks),
          renderingCallbackMs: distribution(timings.submittingFrames),
          windows: windows.flatMap((window, index) =>
            window.intervals.length > 1
              ? [{ startSecond: index * 3, peakImpacts: window.peakImpacts, frameMs: distribution(window.intervals) }]
              : []
          ),
          drawsPerFrame: gl && (audit.draws(gl) - firstDraws) / intervals.length,
          peakImpacts,
          peakLabels,
          peakCasters,
          maxOnOneTarget,
          impactAfterRecovery,
          duplicateInFrame,
          duplicateStarts: [...starts].filter(([, count]) => count > 1),
          movingImpacts: [...positions.values()].filter((points) => points.size > 1).length,
          impactIds: [...starts.keys()],
          amounts: Object.fromEntries(amounts),
        })
      }
      audit.nativeRaf(sample)
    })
  }, duration)
}

test('profiles production Fire Burst in a 20-player combat room and releases effects across lifecycle changes', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(120_000)
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('Performance.enable')
  const fixture = await startBrowserFixtureServer({ fireBurstLoad: sustained ? 'sustained' : true })
  const peers = []
  const errors = []
  const report = {
    chromium: browser.version(),
    clients: 20,
    hardwareRequested: hardware,
    sampleDurationMs: sustained ? 18_000 : 9_000,
    waves: sustained ? 22 : 10,
    phase: 'setup',
    admissionDeferrals: 0,
    memory: [],
    errors,
  }
  const host = page.locator('.playground-canvas')
  const map = page.getByLabel('目前地圖')
  const impactIds = () => host.evaluate((element) => JSON.parse(element.dataset.combatFireImpact ?? '[]').map(({ id }) => id))
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  async function checkpoint(phase) {
    report.phase = phase
    const [{ metrics }, heap, dom, atlas] = await Promise.all([
      devtools.send('Performance.getMetrics'),
      devtools.send('Runtime.getHeapUsage'),
      devtools.send('Memory.getDOMCounters'),
      readAtlasAudit(page),
    ])
    const durations = Object.fromEntries(metrics.filter(({ name }) => /Duration$/.test(name)).map(({ name, value }) => [name, value]))
    report.memory.push({ phase, heap, dom, atlas, durations })
  }
  async function afterGarbageCollection(phase) {
    await devtools.send('HeapProfiler.collectGarbage')
    await checkpoint(`${phase} after GC`)
  }
  function wave(casters = peers) {
    for (const state of casters) {
      const { peer, checkpoint } = state
      if (!checkpoint) throw new Error('Missing SDK owner checkpoint')
      peer.send(inputFrameMessage, {
        protocolVersion: PROTOCOL_VERSION,
        connectionEpoch: checkpoint.connectionEpoch,
        mapEpoch: checkpoint.mapEpoch,
        seq: ++state.seq,
        moveX: 0,
        jumpPressed: false,
        attackPressed: false,
        fireBurstPressed: true,
      })
    }
  }
  async function expectClean() {
    await expect.poll(impactIds).toEqual([])
    await expect(host).toHaveAttribute('data-combat-damage-sprites', '')
  }
  try {
    let seat
    await installAtlasAudit(page, atlases)
    await installPerformanceAudit(page)
    for (let index = 0; index < 19; index++) {
      let peer
      for (let attempt = 1; attempt <= 4; attempt++) {
        try {
          peer = await fixture.joinPreviewPeer()
          break
        } catch (error) {
          if (error.message !== 'WORLD_TICK_BACKLOG' || attempt === 4) throw error
          report.admissionDeferrals++
          await delay(300)
        }
      }
      const state = { peer, seq: 0 }
      peer.onMessage(movementCheckpointMessage, (checkpoint) => (state.checkpoint = checkpoint))
      peers.push(state)
      await delay(80)
    }
    await page.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) => {
      seat = await fixture.reserve(route.request().postDataJSON())
      await route.fulfill({ json: seat })
    })
    const travel = await routeFixtureTravel(page, fixture)
    await page.goto('/?multiplayerDiagnostics=1')
    await page.getByLabel('場景模式').selectOption('multiplayer')
    await expect(map).toHaveText('Forest Entrance')
    await expect(page.getByText('角色預覽', { exact: true })).toHaveCount(0)
    expect(peers.every(({ peer }) => peer.roomId === seat.roomId)).toBe(true)
    await expect(page.getByLabel('同房角色數')).toHaveText('同房 20 人')
    report.admitted = fixture.players(seat).length
    await expect.poll(() => peers.filter(({ checkpoint }) => checkpoint).length).toBe(19)
    const stage = page.getByRole('region', { name: '平台測試場' })
    await stage.focus()
    await checkpoint('before combat')
    report.idle = await collectFrames(host, 2500)
    const initialBacklog = fixture.backlogEpisodes()
    const frames = collectFrames(host, report.sampleDurationMs)
    await delay(250)
    const waveAt = fixture.attackPreviewEvents().length
    for (let index = 0; index < report.waves; index++) {
      wave()
      if (index === 0) await page.keyboard.press('KeyL')
      await delay(750)
    }
    report.frames = await frames
    report.combatBacklog = fixture.backlogEpisodes() - initialBacklog
    const hits = fixture
      .attackPreviewEvents()
      .slice(waveAt)
      .filter(({ attackKind }) => attackKind === 'fire-burst')
    report.hits = hits.length
    report.targets = new Set(hits.map(({ targetId }) => targetId)).size
    report.targetGenerations = [...new Set(hits.map(({ targetId, generation }) => `${targetId}:${generation}`))]
    await expectClean()
    await checkpoint('after combat')
    await afterGarbageCollection('after combat')
    const atlas = await readAtlasAudit(page)
    for (const type of Object.values(atlases)) {
      expect(atlas.bitmaps.filter((name) => name === type)).toHaveLength(1)
      expect(atlas.textures.filter((name) => name === type)).toHaveLength(1)
    }

    async function activeWave() {
      await expect
        .poll(
          async () => {
            wave(peers.slice(0, 2))
            return (await impactIds()).length
          },
          { intervals: [250, 450, 650], timeout: 20_000 }
        )
        .toBeGreaterThan(0)
      return impactIds()
    }
    const beforeDrop = await activeWave()
    const originalCharacter = await host.getAttribute('data-multiplayer-character-id')
    const revision = Number(await host.getAttribute('data-multiplayer-scene-revision'))
    expect(fixture.drop(seat)).toBe(true)
    await expect.poll(() => Boolean(travel()?.sessionId && travel().sessionId !== seat.sessionId)).toBe(true)
    await expect.poll(() => fixture.ownerAck(travel())).toBeGreaterThan(0)
    await expect(host).toHaveAttribute('data-multiplayer-scene-revision', String(revision + 1), { timeout: 15_000 })
    await expect(map).toHaveText('Forest Entrance')
    await expect(host).toHaveAttribute('data-multiplayer-character-id', originalCharacter)
    expect((await impactIds()).some((id) => beforeDrop.includes(id))).toBe(false)
    await expectClean()
    await checkpoint('reconnected')

    async function portal(id, destination) {
      fixture.placeAtLootFixturePortal(travel(), id)
      await expect.poll(() => fixture.movementAt(travel()).eligiblePortal).toBe(id)
      await expect(host).toHaveAttribute('data-local-predicted-x', String(fixture.movementAt(travel()).x))
      await page.keyboard.press('ArrowUp')
      await expect(map).toHaveText(destination)
      await expectClean()
    }
    for (let cycle = 1; cycle <= 3; cycle++) {
      await activeWave()
      await portal('p_to_village', 'Village')
      await portal('p_to_m1', 'Forest Entrance')
      expect(travel().roomId).toBe(seat.roomId)
      await checkpoint(`transfer cycle ${cycle}`)
      await afterGarbageCollection(`transfer cycle ${cycle}`)
    }
    await activeWave()
    fixture.setLootVitals(travel(), { hp: 0 })
    await expect(map).toHaveText('Village', { timeout: 10_000 })
    await expectClean()
    report.respawnHp = fixture.movementAt(travel()).hp
    expect(report.respawnHp).toBeGreaterThan(0)
    await portal('p_to_m1', 'Forest Entrance')
    await activeWave()
    await page.getByRole('button', { name: '卸載場景' }).click()
    await expect(host.locator('canvas')).toHaveCount(0)
    await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
    await checkpoint('disposed')
    await afterGarbageCollection('disposed')

    expect(report.frames.peakImpacts).toBeGreaterThanOrEqual(10)
    expect(report.frames.peakCasters).toBeGreaterThan(1)
    expect(report.frames.maxOnOneTarget).toBeGreaterThan(1)
    expect(report.frames.movingImpacts).toBeGreaterThan(0)
    expect(report.frames.impactAfterRecovery).toBe(true)
    expect(report.frames.duplicateInFrame).toBe(false)
    expect(report.frames.duplicateStarts).toEqual([])
    const authoritative = new Map(hits.map(({ id, amount }) => [id, amount]))
    expect(report.frames.impactIds.every((id) => authoritative.get(id) === report.frames.amounts[id])).toBe(true)
    expect(errors).toEqual([])
    report.phase = 'passed'
  } finally {
    try {
      report.totalBacklog = fixture.backlogEpisodes()
      report.sdkJoined = peers.length
      const path = testInfo.outputPath('fire-burst-load.json')
      await writeFile(path, JSON.stringify(report, null, 2) + '\n')
      await testInfo.attach('fire-burst-load', { path, contentType: 'application/json' })
    } finally {
      await Promise.allSettled(peers.map(({ peer }) => peer.leave()))
      await fixture.close()
    }
  }
})
