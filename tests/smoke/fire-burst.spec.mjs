import { expect, test } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { writeFile } from 'node:fs/promises'
import { startBrowserFixtureServer } from '../../apps/server/test/browser-fixture-server.mjs'
import { fireBurstDurationTicks, initialFireBurstBalance } from '../../packages/game-data/dist/index.js'
import { combatDamageMessage } from '../../packages/protocol/dist/index.js'
import { installAtlasAudit, readAtlasAudit } from './atlas-audit.mjs'
import { routeFixtureRoom, routeFixtureTravel } from './fixture-room-routes.mjs'
import { delayRoomTraffic } from './room-latency.mjs'

const host = (page) => page.locator('.playground-canvas')
const mana = (page) => page.getByLabel('目前 MP')
const castAtlases = { '894x796': 'cast', '325x76': 'staff', '512x128': 'flame', '1536x256': 'impact' }
const { windupTicks, activeTicks } = initialFireBurstBalance
const poseBoundaries = [0, windupTicks, windupTicks + activeTicks, fireBurstDurationTicks]

async function recordCombat(page) {
  await host(page).evaluate((element) => {
    const frames = []
    const animationFrames = []
    const renders = []
    const readCasts = () => JSON.parse(element.dataset.combatCasts ?? '{}')
    let confirmedPeerCast
    globalThis.__viesmaMovementSmoke = {
      record(event) {
        if (event.kind === 'snapshot' && event.accepted && event.player?.attackKind === 'fire-burst') {
          confirmedPeerCast = event.player.attackStartedTick
        }
        if (event.kind === 'render' && event.visualTick !== null && renders.length < 4096) {
          renders.push({ rafMs: event.rafMs, tick: event.visualTick, mode: event.mode, confirmedPeerCast, casts: readCasts() })
        }
      },
    }
    let previous
    function sample(timestamp) {
      if (previous !== undefined && animationFrames.length < 4096) {
        animationFrames.push({ timestamp, interval: timestamp - previous, visibility: element.ownerDocument.visibilityState })
      }
      previous = timestamp
      globalThis.requestAnimationFrame(sample)
    }
    globalThis.requestAnimationFrame(sample)
    const observer = new globalThis.MutationObserver(() => {
      const { combatFireImpact, combatDamageLabels, remoteSnapshotTick } = element.dataset
      frames.push({
        time: globalThis.performance.now(),
        visibility: element.ownerDocument.visibilityState,
        snapshotTick: Number(remoteSnapshotTick),
        casts: readCasts(),
        impacts: JSON.parse(combatFireImpact ?? '[]').filter(({ frame }) => frame !== null),
        labels: (combatDamageLabels ?? '').split(','),
        mp: element.ownerDocument.querySelector('[aria-label="目前 MP"]')?.textContent.trim(),
      })
    })
    observer.observe(element, {
      attributeFilter: ['data-combat-casts', 'data-combat-fire-impact', 'data-combat-damage-labels'],
    })
    globalThis.fireBurstTrace = { frames, animationFrames, renders }
  })
  return (includeTiming = false) =>
    page.evaluate((includeTiming) => {
      const trace = globalThis.fireBurstTrace
      return includeTiming ? trace : trace.frames
    }, includeTiming)
}

async function trackCastPeers(caster, observer, casterId) {
  const observerId = await host(observer).getAttribute('data-multiplayer-character-id')
  await Promise.all(
    [
      [caster, observerId],
      [observer, casterId],
    ].map(([page, peerId]) =>
      page.evaluate((id) => {
        globalThis.__viesmaMovementSmoke.targetCharacterId = id
      }, peerId)
    )
  )
}

function expectCastPresentation({ renders }, castAt, startTick, side) {
  const endTick = startTick + fireBurstDurationTicks
  const before = renders.findLastIndex(({ tick }) => tick < startTick)
  const after = renders.findIndex(({ tick }) => tick >= endTick)
  expect(before, `${side} renderer sampled before cast acceptance`).toBeGreaterThanOrEqual(0)
  expect(after, `${side} renderer sampled after cast completion`).toBeGreaterThan(before)

  // The presentation clock may jump across the whole cast. Otherwise one or
  // more samples in the active window must contain a real pose.
  const during = renders.slice(before + 1, after)
  if (during.length === 0) return
  const poses = during.flatMap((frame) => {
    const pose = castAt(frame)
    return pose ? [pose.index] : []
  })
  expect(poses.length, `${side} rendered during the cast but never drew a cast pose`).toBeGreaterThan(0)
  expect(poses, `${side} cast progresses forward`).toEqual(poses.toSorted((a, b) => a - b))

  // For a confirmed peer cast, a non-held sample strictly inside a phase
  // proves that the presentation clock had an opportunity to show that pose.
  for (let index = 0; index < poseBoundaries.length - 1; index++) {
    const from = startTick + poseBoundaries[index]
    const to = startTick + poseBoundaries[index + 1]
    if (
      during.some(({ tick, mode, confirmedPeerCast }) => mode !== 'hold' && confirmedPeerCast === startTick && from < tick && tick < to)
    ) {
      expect(poses, `${side} sampled confirmed F${index} but never drew it`).toContain(index)
    }
  }
}

async function attachTimeline(testInfo, name, clients, fixture, latency) {
  const traces = await Promise.allSettled(clients.map((read) => read?.(true)))
  const [local, remote] = traces.map((result) => (result.status === 'fulfilled' ? result.value : { unavailable: true }))
  const hits = fixture.attackPreviewEvents().filter(({ attackKind }) => attackKind === 'fire-burst')
  const path = testInfo.outputPath(`${name}.json`)
  await writeFile(
    path,
    JSON.stringify({ hits, local, remote, latency, backlogEpisodes: fixture.backlogEpisodes(), backlogSamples: fixture.backlogSamples() }) +
      '\n'
  )
  await testInfo.attach(name, { path, contentType: 'application/json' })
}

test('delivers late Fire Burst exactly once after recovery at 150 ms RTT, then casts after reconnect and travel', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(75_000)
  const observer = await browser.newPage({ baseURL })
  const fixture = await startBrowserFixtureServer({ fireBurstLoad: true })
  const errors = []
  let read
  let readLocal
  let latency
  for (const client of [page, observer]) client.on('pageerror', (error) => errors.push(error.message))
  try {
    const extraDelay = (message) => (Buffer.from(message).includes(combatDamageMessage) ? 600 : 0)
    const traces = await Promise.all([
      delayRoomTraffic(page, fixture.address, 75),
      delayRoomTraffic(observer, fixture.address, 75, extraDelay),
    ])
    latency = traces[1]
    const initial = await routeFixtureRoom(page, fixture)
    await routeFixtureRoom(observer, fixture)
    const travel = await routeFixtureTravel(page, fixture)
    // Complete both page navigations before either client starts the fixture world.
    for (const client of [page, observer]) {
      await installAtlasAudit(client, castAtlases)
      await client.goto('/?multiplayerDiagnostics=1')
      if (client === page) readLocal = await recordCombat(client)
      else read = await recordCombat(client)
    }
    for (const client of [page, observer]) {
      await client.bringToFront()
      await client.getByLabel('場景模式').selectOption('multiplayer')
      await expect(client.getByLabel('目前地圖')).toHaveText('Forest Entrance', { timeout: 15_000 })
    }
    await expect.poll(async () => (await readAtlasAudit(page)).bitmaps).toEqual(expect.arrayContaining(Object.values(castAtlases)))
    const actor = await host(page).getAttribute('data-multiplayer-character-id')
    await trackCastPeers(page, observer, actor)
    const stage = page.getByRole('region', { name: '平台測試場' })
    await page.bringToFront()
    await stage.focus()
    const ackAtFocus = fixture.ownerAck(initial()) ?? 0
    await expect.poll(() => fixture.ownerAck(initial()) ?? 0).toBeGreaterThan(ackAtFocus)
    await page.keyboard.press('KeyL')
    await expect(mana(page)).toHaveText('MP 29 / 30')
    await expect(mana(observer)).toHaveText('MP 30 / 30')
    const hits = () => fixture.attackPreviewEvents().filter(({ attackKind }) => attackKind === 'fire-burst')
    await expect.poll(() => hits().length).toBeGreaterThan(0)
    const first = hits()
    const ids = new Set(first.map(({ id }) => id))
    const hasImpact = ({ impacts }) => impacts.some(({ id }) => ids.has(id))
    await expect.poll(async () => (await read()).some(hasImpact)).toBe(true)
    await expect(host(observer)).toHaveAttribute('data-combat-fire-impact', '[]')
    const remote = await read(true)
    const local = await readLocal(true)
    const { frames } = remote
    const impactIndex = frames.findIndex(hasImpact)
    const castAt = ({ casts }) => casts.remote?.find(({ id }) => id === actor)
    const startTick = first[0].tick - windupTicks
    expectCastPresentation(local, ({ casts }) => casts.local, startTick, 'local')
    expectCastPresentation(remote, castAt, startTick, 'observer')
    expect(frames[impactIndex].snapshotTick).toBeGreaterThanOrEqual(startTick + fireBurstDurationTicks)
    expect(fixture.movementAt(initial()).action).toBe('none')
    expect(frames.slice(impactIndex).some(castAt)).toBe(false)
    for (const { id, amount } of first) {
      const visible = frames.map(({ impacts }) => impacts.some((entry) => entry.id === id))
      expect(visible.filter((value, index) => value && !visible[index - 1])).toHaveLength(1)
      expect(frames.some(({ labels }) => labels.includes(`${id}:${amount}`))).toBe(true)
    }
    expect(latency.downstream.some(({ delay }) => delay >= 674)).toBe(true)

    const oldSeat = initial()
    const revision = Number(await host(page).getAttribute('data-multiplayer-scene-revision'))
    expect(fixture.drop(oldSeat)).toBe(true)
    await expect.poll(() => Boolean(travel()?.sessionId && travel().sessionId !== oldSeat.sessionId)).toBe(true)
    await expect.poll(() => fixture.ownerAck(travel())).toBeGreaterThan(0)
    await expect(host(page)).toHaveAttribute('data-multiplayer-scene-revision', String(revision + 1), { timeout: 15_000 })
    await expect(host(page)).toHaveAttribute('data-multiplayer-character-id', actor)
    await expect(mana(page)).toHaveText('MP 29 / 30')
    await expect(host(page)).toHaveAttribute('data-combat-fire-impact', '[]')
    for (const [portal, destination] of [
      ['p_to_village', 'Village'],
      ['p_to_m1', 'Forest Entrance'],
    ]) {
      fixture.placeAtLootFixturePortal(travel(), portal)
      await expect.poll(() => fixture.movementAt(travel()).eligiblePortal).toBe(portal)
      await expect(host(page)).toHaveAttribute('data-local-predicted-x', String(fixture.movementAt(travel()).x))
      await page.keyboard.press('ArrowUp')
      await expect(page.getByLabel('目前地圖')).toHaveText(destination)
      await expect(host(page)).toHaveAttribute('data-combat-fire-impact', '[]')
    }
    await page.keyboard.press('KeyL')
    await expect(mana(page)).toHaveText('MP 28 / 30')
    await expect.poll(() => hits().length).toBeGreaterThan(first.length)
    expect(errors).toEqual([])
  } finally {
    try {
      await attachTimeline(testInfo, 'late-fire-burst', [readLocal, read], fixture, latency)
    } finally {
      await observer.close()
      await fixture.close()
    }
  }
})

for (const rtt of [0, 150]) {
  test(`production Fire Burst renders in both browsers at ${rtt ? `${rtt} ms RTT` : 'ordinary latency'}`, async ({
    page,
    browser,
    baseURL,
  }, testInfo) => {
    test.setTimeout(60_000)
    const observer = await browser.newPage({ baseURL })
    const fixture = await startBrowserFixtureServer({ combatScenario: true, extraAttackTarget: true, traceMovement: true })
    const latency = []
    let localFrames
    let remoteFrames
    try {
      const seats = await Promise.all(
        [page, observer].map(async (client) => {
          await installAtlasAudit(client, castAtlases)
          if (rtt) latency.push(await delayRoomTraffic(client, fixture.address, rtt / 2))
          const seat = await routeFixtureRoom(client, fixture)
          await client.goto('/?multiplayerDiagnostics=1')
          if (client === page) localFrames = await recordCombat(client)
          else remoteFrames = await recordCombat(client)
          await client.getByLabel('場景模式').selectOption('multiplayer')
          await expect(client.getByLabel('目前地圖')).toHaveText('Forest Entrance')
          await expect(mana(client)).toHaveText('MP 30 / 30')
          await expect.poll(() => fixture.ownerAck(seat())).toBeGreaterThan(0)
          await expect.poll(async () => (await readAtlasAudit(client)).bitmaps).toEqual(expect.arrayContaining(Object.values(castAtlases)))
          await expect(client.getByText('角色預覽', { exact: true })).toHaveCount(0)
          return seat
        })
      )
      expect(seats[0]().roomId).toBe(seats[1]().roomId)
      const attackerId = await host(page).getAttribute('data-multiplayer-character-id')
      await trackCastPeers(page, observer, attackerId)
      const stage = page.getByRole('region', { name: '平台測試場' })
      const state = page.getByLabel('Beginner 狀態')
      const attackEvents = (kind) => fixture.attackPreviewEvents().filter(({ attackKind }) => attackKind === kind)
      await page.bringToFront()
      await stage.focus()
      await page.keyboard.press('KeyJ')
      await expect.poll(() => attackEvents('melee').length).toBeGreaterThan(0)
      const melee = attackEvents('melee')
      await expect
        .poll(async () => (await localFrames()).some(({ labels }) => labels.includes(`${melee[0].id}:${melee[0].amount}`)))
        .toBe(true)
      await expect(mana(page)).toHaveText('MP 30 / 30')
      await expect(host(page)).toHaveAttribute('data-combat-fire-impact', '[]')
      await expect.poll(() => fixture.movementAt(seats[0]()).action).toBe('none')

      // Step out of melee range before testing the two ranged casts.
      await page.keyboard.down('ArrowLeft')
      try {
        await expect.poll(() => fixture.movementAt(seats[0]()).x).toBeLessThanOrEqual(355)
      } finally {
        await page.keyboard.up('ArrowLeft')
      }
      await expect(state).toContainText('朝左')
      await page.keyboard.press('KeyL')
      await expect(mana(page)).toHaveText('MP 29 / 30')
      await expect.poll(() => fixture.movementAt(seats[0]()).action).toBe('none')
      expect(attackEvents('fire-burst')).toEqual([])
      expect((await localFrames()).flatMap(({ impacts }) => impacts)).toEqual([])

      await stage.focus()
      await page.keyboard.down('ArrowRight')
      try {
        await expect.poll(() => fixture.movementAt(seats[0]()).facing, { intervals: [20, 30, 50] }).toBe('right')
      } finally {
        await page.keyboard.up('ArrowRight')
      }
      await page.keyboard.press('KeyL')
      await expect(mana(page)).toHaveText('MP 28 / 30')
      await expect(mana(observer)).toHaveText('MP 30 / 30')
      await expect.poll(() => attackEvents('fire-burst').length).toBe(2)
      await expect(state).toContainText('朝右')
      const hits = attackEvents('fire-burst')
      expect(new Set(hits.map(({ targetId }) => targetId)).size).toBe(2)
      expect(hits[0].tick).toBe(hits[1].tick)
      for (const [client, read] of [
        ['local', localFrames],
        ['remote', remoteFrames],
      ]) {
        await expect
          .poll(
            async () =>
              (await read()).some(({ impacts, labels }) =>
                hits.every(
                  ({ id, targetId, amount }) =>
                    impacts.some((impact) => impact.id === id && impact.targetId === targetId) && labels.includes(`${id}:${amount}`)
                )
              ),
            { message: `${client} browser renders both authoritative impacts and damage labels` }
          )
          .toBe(true)
      }
      await expect(host(page)).toHaveAttribute('data-combat-fire-impact', '[]')
      await expect(host(observer)).toHaveAttribute('data-combat-fire-impact', '[]')
      await expect(host(page)).not.toHaveAttribute('data-staff-fire-impact')
      const [local, remote] = await Promise.all([localFrames(true), remoteFrames(true)])
      const startTick = hits[0].tick - windupTicks
      expectCastPresentation(local, ({ casts }) => casts.local, startTick, 'local')
      expectCastPresentation(remote, ({ casts }) => casts.remote?.find(({ id }) => id === attackerId), startTick, 'observer')
      for (const { frames: trace } of [local, remote]) {
        const positionCounts = hits.map(({ id }) => {
          let starts = 0
          let visible = false
          const positions = new Set()
          for (const { impacts } of trace) {
            const impact = impacts.find((entry) => entry.id === id)
            if (impact && !visible) starts++
            visible = Boolean(impact)
            if (impact) positions.add(`${impact.x},${impact.y}`)
          }
          expect(starts, `damage event ${id}`).toBe(1)
          return positions.size
        })
        expect(Math.max(...positionCounts)).toBeGreaterThan(1)
      }
      expect((await readAtlasAudit(page)).textures).toEqual(expect.arrayContaining(Object.values(castAtlases)))
      for (const { upstream, downstream } of latency) {
        expect(upstream.some(({ delay }) => delay >= rtt / 2 - 1)).toBe(true)
        expect(downstream.some(({ delay }) => delay >= rtt / 2 - 1)).toBe(true)
      }
    } finally {
      try {
        await attachTimeline(testInfo, 'fire-burst-timeline', [localFrames, remoteFrames], fixture, latency)
      } finally {
        await observer.close()
        await fixture.close()
      }
    }
  })
}
