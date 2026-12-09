import { expect, test } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { writeFile } from 'node:fs/promises'
import { URL } from 'node:url'
import { followCamera } from '../../apps/client/src/rendering/camera.ts'
import { startBrowserFixtureServer } from '../../apps/server/test/browser-fixture-server.mjs'
import attackManifest from '../../content/assets/experimental-beginner-attack.json' with { type: 'json' }
import characterManifest from '../../content/assets/experimental-character.json' with { type: 'json' }
import hoodieManifest from '../../content/assets/experimental-hoodie-01.json' with { type: 'json' }
import modularManifest from '../../content/assets/experimental-modular-character.json' with { type: 'json' }
import swordManifest from '../../content/assets/experimental-training-sword-01.json' with { type: 'json' }
import { bodySize, createWalkthrough, mapById } from '../../packages/simulation/test/graybox-walkthrough.mjs'
import { installAtlasAudit, readAtlasAudit } from '../smoke/atlas-audit.mjs'
import { routeFixtureTravel } from '../smoke/fixture-room-routes.mjs'
import { installFrameClock } from '../smoke/frame-clock.mjs'
import { delayRoomTraffic } from '../smoke/room-latency.mjs'

const previewUrl = '/?parallax=1&character=1'
const texturePattern = /\/game-assets\/beginner-(?:base-body(?:-idle)?|static)-atlas\.[a-f0-9]{16}\.png$/
const atlasDimensions = {
  ...Object.fromEntries(characterManifest.atlases.map(({ width, height }) => [`${width}x${height}`, 'character'])),
  ...Object.fromEntries(modularManifest.atlases.map(({ width, height }) => [`${width}x${height}`, 'modular'])),
  ...Object.fromEntries(hoodieManifest.atlases.map(({ width, height }) => [`${width}x${height}`, 'hoodie'])),
  ...Object.fromEntries(swordManifest.atlases.map(({ width, height }) => [`${width}x${height}`, 'training-sword'])),
  ...Object.fromEntries(attackManifest.atlases.map(({ width, height }) => [`${width}x${height}`, 'slash-02'])),
  '2172x724': 'parallax',
  '1339x727': 'terrain',
}
const canvas = (page) => page.getByRole('img', { name: 'Beginner 平台場景' })
const stage = (page) => page.getByRole('region', { name: '平台測試場' })
const mapLabel = (page) => page.getByLabel('目前地圖')
const previewButton = (page) => page.getByText('角色預覽', { exact: true })
const hud = (page) => page.getByLabel('Beginner 狀態')
const appearance = (page) => page.locator('.playground-canvas').evaluate((host) => JSON.parse(host.dataset.appearance ?? 'null'))

const completeOrder = 'backHair → baseBody → face → frontHair'
const completeAppearance = { backHairVisible: true, frontHairVisible: true, faceVisible: true, order: completeOrder }
const modularOrder = 'backHair → farArm → farLeg → nearLeg → torso → nearArm → head → face → frontHair'
const dressedOrder =
  'backHair → farArm → farSleeve → farLeg → nearLeg → torso → upperClothing → nearArm → nearSleeve → head → face → frontHair'

test('One-hand Slash 02 starts on the landscape touch attack button', async ({ browser, baseURL }) => {
  const fixture = await startBrowserFixtureServer({ combatScenario: true })
  const mobile = await browser.newPage({ baseURL, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })
  try {
    await mobile.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) =>
      route.fulfill({ json: await fixture.reserve(route.request().postDataJSON()) })
    )
    await mobile.goto(previewUrl + '&appearanceDiagnostics=1')
    await mobile.getByLabel('場景模式').selectOption('multiplayer')
    await expect(mapLabel(mobile)).toHaveText('Forest Entrance', { timeout: 15000 })
    await previewButton(mobile).tap()
    await mobile.getByLabel('角色素材').selectOption('paper-doll')
    await mobile.getByRole('combobox', { name: '姿勢', exact: true }).selectOption('attack')
    await previewButton(mobile).tap()
    await mobile.getByRole('button', { name: '攻擊', exact: true }).tap()
    await mobile.waitForFunction(() => {
      const host = globalThis.document.querySelector('.playground-canvas')
      return JSON.parse(host?.dataset.appearance ?? 'null')?.local?.pose === 'attack'
    })
  } finally {
    await mobile.close()
    await fixture.close()
  }
})

test('One-hand Slash 02 follows local and remote combat at 150 ms RTT', async ({ page, browser, baseURL }, testInfo) => {
  await verifyMultiplayerSlash({ page, browser, baseURL }, testInfo, 75)
})

test('One-hand Slash 02 follows local and remote combat at normal latency', async ({ page, browser, baseURL }, testInfo) => {
  await verifyMultiplayerSlash({ page, browser, baseURL }, testInfo, 0)
})

async function verifyMultiplayerSlash({ page, browser, baseURL }, testInfo, oneWayMilliseconds) {
  const fixture = await startBrowserFixtureServer({ combatScenario: true, extraAttackTarget: true, traceMovement: true })
  const observer = await browser.newPage({ baseURL, viewport: { width: 1100, height: 720 } })
  const clients = [page, observer]
  const seats = new Map()
  const requests = []
  try {
    const actorSeat = await routeFixtureTravel(page, fixture)
    const latency = oneWayMilliseconds
      ? await Promise.all(clients.map((client) => delayRoomTraffic(client, fixture.address, oneWayMilliseconds)))
      : []
    await installAtlasAudit(observer, atlasDimensions)
    observer.on('request', (request) => {
      if (request.url().includes('beginner-one-hand-slash-02-atlas')) requests.push(request.url())
    })
    for (const client of clients) {
      await client.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) => {
        const seat = await fixture.reserve(route.request().postDataJSON())
        seats.set(client, seat)
        await route.fulfill({ json: seat })
      })
      await client.goto(previewUrl + '&multiplayerDiagnostics=1&appearanceDiagnostics=1')
      await client.getByLabel('場景模式').selectOption('multiplayer')
      await expect(mapLabel(client)).toHaveText('Forest Entrance', { timeout: 15000 })
      await previewButton(client).click()
      await client.getByLabel('角色素材').selectOption('paper-doll')
      await client.getByRole('combobox', { name: '姿勢', exact: true }).selectOption('attack')
      await previewButton(client).click()
      await client.locator('.playground-canvas').evaluate((host, local) => {
        const result = []
        globalThis.attackRows = result
        let previous
        function record(now) {
          if (!host.isConnected || result.length >= 900) return
          const timing = JSON.parse(host.dataset.attackTimeline ?? 'null')
          const appearance = JSON.parse(host.dataset.appearance ?? 'null')
          const actor = local ? appearance?.local : appearance?.remote[0]
          const feedback = timing?.feedback ?? []
          const sample = JSON.stringify([actor?.pose, actor?.frameIndex, actor?.renderState, feedback.map(({ id }) => id)])
          if (sample !== previous) {
            previous = sample
            result.push({
              now,
              timing,
              pose: actor?.pose,
              frame: actor?.frameIndex,
              state: actor?.renderState,
              feedback,
              visibleLabels: host.dataset.combatDamageLabels ?? '',
            })
          }
          globalThis.requestAnimationFrame(record)
        }
        globalThis.requestAnimationFrame(record)
      }, client === page)
    }
    await expect(page.getByLabel('同房角色數')).toHaveText('同房 2 人')
    const trace = fixture.startMovementTrace(seats.get(page), Date.now())
    const rows = (client) => client.evaluate(() => globalThis.attackRows)
    const monsterHits = ({ feedback }) => feedback.filter(({ kind, progress }) => kind === 'monster' && progress < 0.2)
    const hasMultiHit = (entry) => monsterHits(entry).length === 2
    await stage(page).focus()
    await page.keyboard.down('ArrowLeft')
    await page.keyboard.press('KeyJ')
    await page.waitForFunction(() => Number(globalThis.document.querySelector('.playground-canvas')?.dataset.localPredictedX) < 411)
    await page.keyboard.up('ArrowLeft')
    await expect.poll(async () => (await rows(page)).some(({ pose }) => pose === 'attack')).toBe(true)
    await expect.poll(async () => (await rows(observer)).some(({ pose, frame }) => pose === 'attack' && frame === 2)).toBe(true)
    const resources = await readAtlasAudit(observer)
    expect(Object.values(resources).map((ids) => ids.filter((id) => id === 'slash-02').length)).toEqual([1, 1])
    expect((await rows(page)).flatMap(monsterHits)).toEqual([])
    expect((await rows(observer)).flatMap(monsterHits)).toEqual([])

    // 棚內真實冷卻與輸入邊界。上一揮的遠端起點已過，等一小段後在原地向右。
    await expect.poll(async () => (await appearance(observer))?.remote[0]?.pose).toBe('idle')
    await page.keyboard.down('ArrowRight')
    await page.waitForFunction(() => Number(globalThis.document.querySelector('.playground-canvas')?.dataset.localPredictedX) >= 417)
    await page.keyboard.up('ArrowRight')
    await page.keyboard.press('KeyJ')
    for (const client of clients) {
      await expect.poll(async () => (await rows(client)).some(hasMultiHit)).toBe(true)
    }
    const server = trace.stop()
    const acceptedTicks = [
      ...new Set(server.events.flatMap(({ attackAcceptedTick }) => (attackAcceptedTick === undefined ? [] : [attackAcceptedTick]))),
    ]
    const attacks = fixture.attackPreviewEvents().filter(({ kind }) => kind === 'monster')
    const result = { acceptedTicks, server: attacks, local: await rows(page), remote: await rows(observer), latency }
    await writeFile(testInfo.outputPath('local-remote-timing.json'), JSON.stringify(result, null, 2) + '\n')
    expect(acceptedTicks).toHaveLength(2)
    expect(
      result.local.some(({ pose, frame, timing }) => pose === 'attack' && frame === 0 && timing?.localAttackStartedTick === undefined)
    ).toBe(true)
    expect(new Set(attacks.map(({ targetId }) => targetId)).size).toBe(2)
    expect(attacks.map(({ tick }) => tick)).toEqual([acceptedTicks[1] + 4, acceptedTicks[1] + 4])
    for (const recorded of [result.local, result.remote]) {
      const first = recorded.find(hasMultiHit)
      expect(first.timing.presentation).toBeGreaterThanOrEqual(attacks[0].tick)
      expect(first).toMatchObject({ pose: 'attack', frame: 1 })
      expect(monsterHits(first).map(({ id }) => id)).toEqual(attacks.map(({ id }) => id))
    }
    expect(requests).toHaveLength(1)
    await expect.poll(async () => (await rows(observer)).some(({ state, pose }) => state === 'hurt' && pose !== 'attack')).toBe(true)
    expect(fixture.approachSlime(seats.get(page), 1)).toBe(true)
    await expect.poll(async () => (await rows(observer)).some(({ state, pose }) => state === 'death' && pose !== 'attack')).toBe(true)
    const actor = page.locator('.playground-canvas')
    const characterId = await actor.getAttribute('data-multiplayer-character-id')
    fixture.advanceWorldTicks(90)
    await expect(mapLabel(page)).toHaveText('Village', { timeout: 15000 })
    await expect(actor).toHaveAttribute('data-multiplayer-map-epoch', '1')
    await expect(actor).toHaveAttribute('data-combat-damage-seen', '0')
    const arrival = actorSeat()
    expect(fixture.drop(arrival)).toBe(true)
    await expect(actor).toHaveAttribute('data-multiplayer-scene-revision', '3', { timeout: 15000 })
    expect(actorSeat().roomId).toBe(arrival.roomId)
    expect(actorSeat().sessionId).not.toBe(arrival.sessionId)
    await expect(actor).toHaveAttribute('data-multiplayer-character-id', characterId)
    await expect.poll(() => actor.evaluate((host) => JSON.parse(host.dataset.attackTimeline ?? 'null')?.feedback)).toEqual([])
    await observer.getByRole('button', { name: '卸載場景' }).click()
    await expect.poll(() => readAtlasAudit(observer)).toEqual({ bitmaps: [], textures: [] })
    await writeFile(
      testInfo.outputPath('local-remote-timing.json'),
      JSON.stringify(
        {
          ...result,
          local: await rows(page),
          remote: await rows(observer),
          resourceReuse: resources,
          transfer: { map: 'Village', mapEpoch: 1, reconnectedToSameRoom: true, staleFeedback: 0 },
        },
        null,
        2
      ) + '\n'
    )
  } finally {
    await observer.close()
    await fixture.close()
  }
}

test('One-hand Slash 02 plays and steps through the fitted poses before a gameplay attack in Forest Entrance', async ({
  page,
}, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, atlasDimensions)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const errors = []
  const requests = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (request.url().includes('beginner-one-hand-slash-02-atlas')) requests.push(request.url())
  })
  await page.goto(previewUrl + '&appearanceDiagnostics=1')
  await expect(canvas(page)).toBeVisible()
  await draw(12)
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  await page.getByRole('combobox', { name: '姿勢', exact: true }).selectOption('attack')
  await expect(page.getByRole('combobox', { name: '姿勢', exact: true }).locator('option')).toHaveText([
    'Idle',
    'Attack · One-hand Slash 02',
    'Staff Cast Preview',
  ])
  const frames = attackManifest.atlases[0].attackPose.frames
  const selected = page.getByLabel('Attack Frame')
  const body = page.getByRole('combobox', { name: 'Attack 素體', exact: true })
  const samples = []
  async function current(ticks = 0) {
    await draw(ticks)
    return (await appearance(page))?.local
  }
  for (const frame of frames) {
    await selected.selectOption(String(frame.index))
    await expect.poll(async () => (await current())?.frameIndex).toBe(frame.index)
    const model = await current()
    expect(model).toMatchObject({ pose: 'attack', attachments: frame.attachments, backHairVisible: true, faceVisible: true })
    expect(model.order.split(' → ').includes('farArm')).toBe(frame.index === 0)
    expect(model.weapon).toBeDefined()
    samples.push(model)
  }
  expect(samples[0].weapon.tip.y + 320).toBeLessThan(0)
  expect(samples[1].weapon.tip.x + 192).toBeLessThan(0)
  expect(samples[2].weapon.tip.y).toBeGreaterThan(samples[1].weapon.tip.y + 45)
  await body.selectOption('full')
  expect((await current()).order).toContain('baseBody')
  await body.selectOption('modular')
  await page.getByLabel('本機角色朝向').selectOption('right')
  expect(await current()).toMatchObject({ facing: 'right', weapon: samples[2].weapon })
  await page.getByLabel('本機角色朝向').selectOption('left')
  await page.getByLabel('Hair', { exact: true }).selectOption('')
  await page.getByLabel('Face', { exact: true }).selectOption('')
  await page.getByLabel('顯示武器').uncheck()
  expect(await current()).toMatchObject({ backHairVisible: false, frontHairVisible: false, faceVisible: false })
  expect((await current()).weapon).toBeUndefined()
  await page.getByLabel('Hair', { exact: true }).selectOption('red-01')
  await page.getByLabel('Face', { exact: true }).selectOption('face-01')
  await page.getByLabel('顯示武器').check()

  const fitTitle = page.getByText('Training Sword 01 校正', { exact: true })
  await fitTitle.click()
  const fitting = page.locator('details').filter({ has: fitTitle }).last()
  await fitting.getByLabel('水平偏移 X').press('ArrowRight')
  await fitting.getByRole('button', { name: '複製校正 JSON' }).click()
  expect(JSON.parse(await page.evaluate(() => globalThis.navigator.clipboard.readText()))).toEqual({
    ...frames[2].weaponCalibration,
    xPx: frames[2].weaponCalibration.xPx + 0.5,
  })
  await fitting.getByRole('button', { name: '重置校正' }).click()
  await fitTitle.click()
  await page.getByRole('button', { name: 'Frame Step' }).click()
  expect((await current()).frameIndex).toBe(0)
  await page.getByRole('button', { name: 'Play Once' }).click()
  expect((await current()).frameIndex).toBe(0)
  expect((await current(4)).frameIndex).toBe(1)
  expect((await current(3)).frameIndex).toBe(2)
  expect((await current(8)).frameIndex).toBe(2)
  await page.getByLabel('Attack timing').selectOption('4/1/9')
  await page.getByRole('button', { name: 'Attack Loop' }).click()
  expect((await current()).frameIndex).toBe(0)
  expect((await current(4)).frameIndex).toBe(1)
  expect((await current(1)).frameIndex).toBe(2)
  expect((await current(9)).frameIndex).toBe(0)
  await page.getByLabel('Attack timing').selectOption('4/3/7')
  await page.getByRole('button', { name: 'Gameplay Attack' }).click()
  await previewButton(page).click()

  const plan = createWalkthrough()
  plan.approach('p_to_m1')
  plan.advance({ portalPressed: true })
  await stage(page).focus()
  let held = 0
  for (const { input } of plan.trace) {
    const move = input.moveX ?? 0
    if (held !== move) {
      if (held) await page.keyboard.up(held < 0 ? 'ArrowLeft' : 'ArrowRight')
      if (move) await page.keyboard.down(move < 0 ? 'ArrowLeft' : 'ArrowRight')
      held = move
    }
    if (input.jumpPressed) await page.keyboard.press('Space')
    if (input.portalPressed) await page.keyboard.press('ArrowUp')
    await draw(1)
  }
  if (held) await page.keyboard.up(held < 0 ? 'ArrowLeft' : 'ArrowRight')
  await expect(mapLabel(page)).toHaveText('Forest Entrance')
  await expect
    .poll(async () => {
      await draw(0)
      return Number(await page.locator('.playground-canvas').getAttribute('data-parallax-textures'))
    })
    .toBeGreaterThanOrEqual(4)
  await page.keyboard.press('KeyJ')
  const observed = new Set()
  for (let tick = 0; tick < 16; tick++) {
    const model = await current(1)
    if (model?.pose !== 'attack' || observed.has(model.frameIndex)) continue
    observed.add(model.frameIndex)
    await canvas(page).screenshot({ path: testInfo.outputPath(`game-forest-f${model.frameIndex}.png`) })
  }
  expect([...observed]).toEqual([0, 1, 2])
  expect((await current(2)).pose).toBe('idle')
  expect(requests).toHaveLength(1)
  const resource = await readAtlasAudit(page)
  for (const resources of Object.values(resource)) expect(resources.filter((id) => id === 'slash-02')).toEqual(['slash-02'])
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
  expect(errors).toEqual([])
  await writeFile(testInfo.outputPath('attack-preview.json'), JSON.stringify({ samples, requests, resource }, null, 2) + '\n')
})

test('Training Sword aligns every Idle frame and preserves the neutral fallback in Forest Entrance', async ({ page }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, atlasDimensions)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const requests = []
  const errors = []
  page.on('request', (request) => {
    if (request.url().includes('training-sword-01-atlas')) requests.push(request.url())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(previewUrl + '&appearanceDiagnostics=1')
  await expect(canvas(page)).toBeVisible({ timeout: 15000 })
  await draw(30)
  await expect(mapLabel(page)).toHaveText('Village')
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  const selector = page.getByLabel('Weapon', { exact: true })
  await expect(selector.locator('option')).toHaveText(['None', 'Training Sword 01'])
  expect(requests).toHaveLength(0)
  await selector.selectOption('training-sword-01')
  await expect(page.getByLabel('六片素體')).toBeChecked()
  async function current() {
    await draw(0)
    return (await appearance(page))?.local
  }
  await expect.poll(async () => (await current())?.order).toContain('torso → weaponBack → nearArm')
  const sampled = []
  for (const index of [0, 1, 2, 3]) {
    await page.getByLabel('動畫幀').selectOption(String(index))
    const sample = await current()
    sampled.push(sample)
    expect(sample.frameIndex).toBe(index)
    expect(sample.weapon.grip.x).toBeCloseTo(sample.attachments.mainHand.x - 192 + 8, 8)
    expect(sample.weapon.grip.y).toBeCloseTo(sample.attachments.mainHand.y - 320 + 0.5, 8)
  }
  await page.getByLabel('武器尺寸').selectOption('64')
  await page.getByLabel('武器遮擋').selectOption('weaponFront')
  const enlarged = await current()
  expect(enlarged.order).toContain('frontHair → weaponFront')
  const length = ({ grip, tip }) => Math.hypot(grip.x - tip.x, grip.y - tip.y)
  expect(length(enlarged.weapon)).toBeCloseTo(length(sampled[3].weapon), 8)
  await page.getByLabel('武器尺寸').selectOption('36')
  expect(length((await current()).weapon)).toBeCloseTo((length(sampled[3].weapon) * 36) / 64, 8)
  await page.getByLabel('Hair', { exact: true }).selectOption('')
  await page.getByLabel('Face', { exact: true }).selectOption('')
  expect(await current()).toMatchObject({ backHairVisible: false, frontHairVisible: false, faceVisible: false, weapon: expect.any(Object) })
  await page.getByLabel('顯示武器').uncheck()
  expect((await current()).weapon).toBeUndefined()
  await page.getByLabel('顯示武器').check()
  expect((await current()).weapon).toBeDefined()
  await page.getByLabel('Hair', { exact: true }).selectOption('red-01')
  await page.getByLabel('Face', { exact: true }).selectOption('face-01')
  const fittingTitle = page.getByText('Training Sword 01 校正', { exact: true })
  await fittingTitle.click()
  const fitting = page.locator('details').filter({ has: fittingTitle }).last()
  await fitting.getByLabel('水平偏移 X').press('ArrowRight')
  await fitting.getByLabel('旋轉偏移').press('ArrowRight')
  await fitting.getByRole('button', { name: '複製校正 JSON' }).click()
  const clipboard = await page.evaluate(() => globalThis.navigator.clipboard.readText())
  expect(JSON.parse(clipboard)).toMatchObject({
    xPx: 8.5,
    yPx: 0.5,
    scale: 1.03,
    rotationDeg: 108,
    lengthWorldUnits: 36,
    slot: 'weaponFront',
  })
  await fitting.getByRole('button', { name: '重置校正' }).click()
  await expect(page.getByLabel('武器尺寸')).toHaveValue('64')
  await expect(page.getByLabel('武器遮擋')).toHaveValue('weaponBack')
  await expect(fitting.getByLabel('旋轉偏移')).toHaveValue('107')
  await fitting.getByRole('button', { name: '複製校正 JSON' }).click()
  const restored = await page.evaluate(() => globalThis.navigator.clipboard.readText())
  expect(JSON.parse(restored)).toEqual({ xPx: 8, yPx: 0.5, scale: 1.03, rotationDeg: 107, lengthWorldUnits: 64, slot: 'weaponBack' })
  await fittingTitle.click()
  await page.getByLabel('動畫幀').selectOption('')
  await previewButton(page).click()

  const plan = createWalkthrough()
  plan.approach('p_to_m1')
  plan.advance({ portalPressed: true })
  await stage(page).focus()
  let held = 0
  for (const { input } of plan.trace) {
    const move = input.moveX ?? 0
    if (held !== move) {
      if (held) await page.keyboard.up(held < 0 ? 'ArrowLeft' : 'ArrowRight')
      if (move) await page.keyboard.down(move < 0 ? 'ArrowLeft' : 'ArrowRight')
      held = move
    }
    if (input.jumpPressed) await page.keyboard.press('Space')
    if (input.portalPressed) await page.keyboard.press('ArrowUp')
    await draw(1)
  }
  if (held) await page.keyboard.up(held < 0 ? 'ArrowLeft' : 'ArrowRight')
  await expect(mapLabel(page)).toHaveText('Forest Entrance')
  await draw(12)
  const forest = await current()
  expect(forest).toMatchObject({ backHairVisible: true, frontHairVisible: true, faceVisible: true, weapon: expect.any(Object) })
  await expect
    .poll(async () => {
      await draw(0)
      return Number(await page.locator('.playground-canvas').getAttribute('data-parallax-textures'))
    })
    .toBeGreaterThanOrEqual(4)
  await canvas(page).screenshot({ path: testInfo.outputPath('game-forest-entrance.png') })
  await previewButton(page).click()
  await page.getByLabel('握柄支點').check()
  await page.getByLabel('劍刃軸').check()
  await previewButton(page).click()
  await draw(0)
  await canvas(page).screenshot({ path: testInfo.outputPath('game-grip-diagnostics.png') })

  async function nonIdle(state, advance = 2) {
    await draw(advance)
    const sample = await current()
    expect(sample).toMatchObject({ renderState: state, pose: 'neutral', frameIndex: 0, weapon: sampled[0].weapon })
    sampled.push(sample)
  }
  await stage(page).focus()
  await page.keyboard.down('ArrowLeft')
  await nonIdle('run')
  expect((await current()).facing).toBe('left')
  await page.keyboard.up('ArrowLeft')
  await page.keyboard.down('ArrowRight')
  await nonIdle('run')
  expect((await current()).facing).toBe('right')
  await page.keyboard.up('ArrowRight')
  await draw(10)
  await page.keyboard.press('Space')
  await nonIdle('jump')
  await draw(40)
  await page.keyboard.press('KeyJ')
  await nonIdle('attack')
  await draw(40)
  await page.getByRole('button', { name: '測試受傷' }).click()
  await nonIdle('hurt')
  await canvas(page).screenshot({ path: testInfo.outputPath('game-hurt-neutral.png') })
  expect(requests).toHaveLength(1)
  const resources = await readAtlasAudit(page)
  for (const values of Object.values(resources)) expect(values.filter((id) => id === 'training-sword')).toEqual(['training-sword'])
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
  expect(errors).toEqual([])
  await writeFile(testInfo.outputPath('sword-preview.json'), JSON.stringify({ sampled, forest, resources, requests }, null, 2) + '\n')
})

test('Training Sword visual comparison shares one atlas for local and interpolated remote players', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const fixture = await startBrowserFixtureServer()
  const viewport = { width: 1080, height: 675 }
  await page.setViewportSize(viewport)
  const peer = await browser.newPage({ baseURL, viewport })
  const requests = []
  try {
    await installAtlasAudit(page, atlasDimensions)
    page.on('request', (request) => {
      if (request.url().includes('training-sword-01-atlas')) requests.push(request.url())
    })
    for (const client of [page, peer]) {
      await client.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) =>
        route.fulfill({ json: await fixture.reserve(route.request().postDataJSON()) })
      )
      await client.goto(previewUrl + '&multiplayerDiagnostics=1&appearanceDiagnostics=1')
      await client.getByLabel('場景模式').selectOption('multiplayer')
      await expect(mapLabel(client)).toHaveText('Forest Entrance', { timeout: 15000 })
      await previewButton(client).click()
      await client.getByLabel('角色素材').selectOption('paper-doll')
      if (client === page) await client.getByLabel('Weapon', { exact: true }).selectOption('training-sword-01')
      await previewButton(client).click()
    }
    await expect(page.getByLabel('同房角色數')).toHaveText('同房 2 人')
    await expect.poll(async () => (await appearance(page))?.remote[0]?.order).toContain('weaponBack')
    await expect.poll(async () => (await appearance(peer))?.local.order).toBe(completeOrder)
    const host = peer.locator('.playground-canvas')
    const x = () => host.evaluate((element) => Number(element.dataset.localPredictedX))
    const startX = await x()
    await stage(peer).focus()
    await peer.keyboard.down('ArrowRight')
    await expect.poll(async () => (await appearance(page))?.remote[0]?.pose).toBe('neutral')
    await expect.poll(x).toBeGreaterThan(startX + 96)
    await peer.keyboard.up('ArrowRight')
    await expect.poll(async () => (await appearance(page))?.remote[0]?.pose).toBe('idle')
    const observer = await appearance(page)
    expect(observer.local.weapon).toBeDefined()
    expect(observer.remote[0].weapon).toBeDefined()
    await canvas(page).screenshot({ path: testInfo.outputPath('game-local-and-remote.png') })
    const resources = await readAtlasAudit(page)
    for (const values of Object.values(resources)) expect(values.filter((id) => id === 'training-sword')).toEqual(['training-sword'])
    expect(requests).toHaveLength(1)
    await page.getByRole('button', { name: '卸載場景' }).click()
    await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
    await writeFile(testInfo.outputPath('sword-multiplayer.json'), JSON.stringify({ observer, resources, requests }, null, 2) + '\n')
  } finally {
    await peer.close()
    await fixture.close()
  }
})

test('Hoodie 01 mirrors all layers and only refreshes the offscreen cache when content changes', async ({ page }, testInfo) => {
  await page.goto('/?character=1')
  const { images, metrics } = await page.evaluate(
    async (path) => (await import(path)).inspectPaperDoll('hoodie-01'),
    '/test/modular-body-browser.mjs'
  )
  await writeFile(testInfo.outputPath('hoodie-gpu.json'), JSON.stringify(metrics, null, 2) + '\n')
  for (const [name, base64] of Object.entries(images)) {
    await writeFile(testInfo.outputPath(`${name}.png`), Buffer.from(base64, 'base64'))
  }
  expect(metrics.positionOnly).toEqual({ frames: 60, invalidations: 0, offscreenDraws: 0 })
  for (const change of Object.values(metrics.changes)) {
    expect(change.invalidations).toBe(1)
    expect(change.offscreenDraws).toBeGreaterThan(0)
  }
  expect(metrics.mirror.changed).toBe(0)
  expect(metrics.calibratedMirror.changed).toBe(0)
})

test('Hoodie 01 switches and resets whole-outfit calibration through the existing preview', async ({ page }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, atlasDimensions)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/?character=1&appearanceDiagnostics=1')
  await expect(canvas(page)).toBeVisible()
  await draw(30)
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  await expectCharacterTextures(page, draw, 5)
  await page.getByLabel('動畫幀').selectOption('2')
  const clothing = page.getByLabel('Clothing')
  await expect(clothing.locator('option')).toHaveText(['None', 'Hoodie 01', 'Diagnostic Clothing'])
  await clothing.selectOption('hoodie-01')
  await expect(page.getByLabel('六片素體')).toBeChecked()
  await expect
    .poll(async () => {
      await draw(0)
      return (await appearance(page))?.local
    })
    .toMatchObject({ frameIndex: 2, order: dressedOrder })
  await page.getByText('Hoodie 01 校正', { exact: true }).click()
  const fitting = page
    .locator('details')
    .filter({ has: page.getByText('Hoodie 01 校正', { exact: true }) })
    .last()
  const x = fitting.getByLabel('水平偏移 X')
  const y = fitting.getByLabel('垂直偏移 Y')
  const scale = fitting.getByLabel('等比縮放')
  await x.press('ArrowRight')
  await y.press('ArrowLeft')
  await scale.press('ArrowRight')
  await fitting.getByRole('button', { name: '複製校正 JSON' }).click()
  await expect
    .poll(() => page.evaluate(async () => JSON.parse(await globalThis.navigator.clipboard.readText())))
    .toEqual({
      xPx: 0.5,
      yPx: -0.5,
      scale: 1.01,
    })
  await clothing.selectOption('')
  await draw(0)
  expect((await appearance(page)).local.order).toBe(modularOrder)
  await clothing.selectOption('hoodie-01')
  await page.getByText('Hoodie 01 校正', { exact: true }).click()
  await expect(x).toHaveValue('0.5')
  await fitting.getByRole('button', { name: '重置校正' }).click()
  await expect(x).toHaveValue('0')
  await expect(y).toHaveValue('0')
  await expect(scale).toHaveValue('1')
  for (const label of ['Hair', 'Face']) await page.getByLabel(label, { exact: true }).selectOption('')
  await draw(0)
  expect((await appearance(page)).local).toMatchObject({
    frameIndex: 2,
    backHairVisible: false,
    frontHairVisible: false,
    faceVisible: false,
  })
  await page.getByLabel('Hair', { exact: true }).selectOption('red-01')
  await page.getByLabel('Face', { exact: true }).selectOption('face-01')
  await page.getByLabel('動畫幀').selectOption('')
  await draw(18)
  await previewButton(page).click()
  await stage(page).focus()
  const states = []
  for (const [key, ticks] of [
    ['ArrowLeft', 5],
    ['ArrowRight', 6],
    ['Space', 26],
    ['KeyJ', 22],
  ]) {
    await page.keyboard.down(key)
    for (let index = 0; index < ticks; index += 1) {
      await draw(1)
      states.push((await appearance(page)).local)
    }
    await page.keyboard.up(key)
    await draw(5)
  }
  expect(states.map(({ renderState }) => renderState)).toEqual(expect.arrayContaining(['run', 'jump', 'fall', 'attack']))
  expect(states.map(({ facing }) => facing)).toEqual(expect.arrayContaining(['left', 'right']))
  for (const state of states) {
    expect(state.order).toBe(dressedOrder)
    if (state.renderState !== 'idle') expect(state).toMatchObject({ pose: 'neutral', frameIndex: 0 })
  }
  await capture(page, testInfo, 'hoodie-desktop')
  await writeFile(testInfo.outputPath('hoodie-states.json'), JSON.stringify(states, null, 2) + '\n')
  expect((await readAtlasAudit(page)).textures.filter((id) => id === 'hoodie')).toEqual(['hoodie'])
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
})

test('an unavailable Hoodie 01 atlas keeps the whole garment hidden', async ({ page }) => {
  await page.route('**/game-assets/beginner-hoodie-01-atlas.*.png', (route) => route.abort())
  await page.goto('/?character=1&appearanceDiagnostics=1')
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  const failed = page.waitForEvent('requestfailed', (request) => request.url().includes('beginner-hoodie-01-atlas'))
  await page.getByLabel('Clothing').selectOption('hoodie-01')
  await failed
  await expect.poll(async () => (await appearance(page))?.local.order).toBe(modularOrder)
})

test('compares original and modular pixels with Pixi WebGL at fractional positions', async ({ page }, testInfo) => {
  await page.goto('/?character=1')
  const { images, metrics } = await page.evaluate(async (path) => (await import(path)).inspectPaperDoll(), '/test/modular-body-browser.mjs')
  await writeFile(testInfo.outputPath('modular-gpu.json'), JSON.stringify(metrics, null, 2) + '\n')
  for (const [name, base64] of Object.entries(images)) {
    await writeFile(testInfo.outputPath(`${name}.png`), Buffer.from(base64, 'base64'))
  }
  expect(metrics.comparison).toHaveLength(16)
  expect(metrics.comparison.every(({ changed }) => changed === 0)).toBe(true)
  expect(metrics.mirror.changed).toBe(0)
  for (const { name, color, before, after } of metrics.coverage) {
    if (color) {
      expect(Math.max(...color.map((value, index) => Math.abs(value - after[index]))), name).toBeLessThanOrEqual(4)
    } else if (name === 'near arm in front of the shirt') {
      expect(Math.max(...before.map((value, index) => Math.abs(value - after[index]))), name).toBeLessThanOrEqual(2)
    } else {
      expect(after, name).toEqual(before)
    }
  }
})

test('switches modular body, shirt and appearance without disturbing the animation clock', async ({ page }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, atlasDimensions)
  await page.goto('/?character=1&appearanceDiagnostics=1')
  await expect(canvas(page)).toBeVisible()
  await draw(30)
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  await expectCharacterTextures(page, draw, 5)
  const framePicker = page.getByLabel('動畫幀')
  await framePicker.selectOption('2')
  await page.getByLabel('六片素體').check()
  await page.getByLabel('Clothing').selectOption('diagnostic-shirt')
  await page.getByLabel('圖層順序').check()
  await expect
    .poll(async () => {
      await draw(0)
      return (await appearance(page))?.local
    })
    .toMatchObject({ order: dressedOrder, frameIndex: 2 })
  const pose = (await appearance(page)).local.attachments
  await page.getByLabel('Hair', { exact: true }).selectOption('')
  await page.getByLabel('Face', { exact: true }).selectOption('')
  await draw(24)
  expect((await appearance(page)).local).toMatchObject({
    frameIndex: 2,
    attachments: pose,
    backHairVisible: false,
    frontHairVisible: false,
    faceVisible: false,
  })
  await page.getByLabel('Hair', { exact: true }).selectOption('red-01')
  await page.getByLabel('Face', { exact: true }).selectOption('face-01')
  await page.getByLabel('本機角色朝向').selectOption('right')
  await page.getByLabel('角色高度').selectOption('90')
  await draw(0)
  expect((await appearance(page)).local).toMatchObject({ order: dressedOrder, frameIndex: 2, facing: 'right', attachments: pose })
  await capture(page, testInfo, 'modular-desktop')
  await page.getByLabel('本機角色朝向').selectOption('gameplay')
  await page.getByLabel('角色高度').selectOption('80')
  await page.getByLabel('六片素體').uncheck()
  await draw(0)
  expect((await appearance(page)).local).toMatchObject({ order: completeOrder, frameIndex: 2, attachments: pose })
  await page.getByLabel('六片素體').check()
  await page.getByLabel('播放速度').selectOption('2')
  await framePicker.selectOption('')
  await draw(3)
  const advanced = (await appearance(page)).local.frameIndex
  await page.getByRole('button', { name: 'Pause' }).click()
  await draw(12)
  expect((await appearance(page)).local.frameIndex).toBe(advanced)
  await previewButton(page).click()
  await stage(page).focus()
  const states = []
  for (const [key, ticks] of [
    ['ArrowLeft', 5],
    ['ArrowRight', 6],
    ['Space', 26],
    ['KeyJ', 22],
  ]) {
    await page.keyboard.down(key)
    for (let index = 0; index < ticks; index += 1) {
      await draw(1)
      states.push((await appearance(page)).local)
    }
    await page.keyboard.up(key)
    await draw(5)
  }
  expect(states.map(({ renderState }) => renderState)).toEqual(expect.arrayContaining(['run', 'jump', 'fall', 'attack']))
  expect(states.some(({ facing }) => facing === 'left') && states.some(({ facing }) => facing === 'right')).toBe(true)
  for (const state of states) {
    expect(state.order).toBe(dressedOrder)
    if (state.renderState !== 'idle') expect(state).toMatchObject({ pose: 'neutral', frameIndex: 0 })
  }
  await writeFile(testInfo.outputPath('modular-state-trace.json'), JSON.stringify(states, null, 2) + '\n')
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
})

test('a missing modular atlas keeps the entire original Paper Doll and omits the shirt', async ({ page }) => {
  await page.route('**/game-assets/beginner-modular-body-atlas.*.png', (route) => route.abort())
  await page.goto('/?character=1&appearanceDiagnostics=1')
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  const failed = page.waitForEvent('requestfailed', (request) => request.url().includes('beginner-modular-body-atlas'))
  await page.getByLabel('六片素體').check()
  await page.getByLabel('Clothing').selectOption('diagnostic-shirt')
  await failed
  await expect.poll(async () => (await appearance(page))?.local).toMatchObject(completeAppearance)
})

async function installModularGpuAudit(page) {
  await page.addInitScript(() => {
    const contexts = new WeakMap()
    function state(gl) {
      if (!contexts.has(gl)) contexts.set(gl, { draws: 0, sizes: new Map(), targets: new Set() })
      return contexts.get(gl)
    }
    const prototype = globalThis.WebGL2RenderingContext.prototype
    function observe(method, callback) {
      const run = prototype[method]
      prototype[method] = function (...args) {
        const result = run.apply(this, args)
        callback(this, args)
        return result
      }
    }
    for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      observe(method, (gl) => {
        state(gl).draws += 1
      })
    }
    observe('texStorage2D', (gl, [target, , , width, height]) => {
      if (target === gl.TEXTURE_2D) state(gl).sizes.set(gl.getParameter(gl.TEXTURE_BINDING_2D), [width, height])
    })
    observe('texImage2D', (gl, [target, level, , width, height]) => {
      if (target === gl.TEXTURE_2D && level === 0 && Number.isInteger(width) && Number.isInteger(height)) {
        state(gl).sizes.set(gl.getParameter(gl.TEXTURE_BINDING_2D), [width, height])
      }
    })
    observe('framebufferTexture2D', (gl, [, attachment, , texture]) => {
      if (texture && attachment === gl.COLOR_ATTACHMENT0) state(gl).targets.add(texture)
    })
    observe('deleteTexture', (gl, [texture]) => {
      state(gl).sizes.delete(texture)
      state(gl).targets.delete(texture)
    })
    globalThis.readModularGpuAudit = (gl) => {
      const { draws, sizes, targets } = state(gl)
      return {
        draws,
        targets: gl.isContextLost() ? [] : Array.from(targets, (texture) => sizes.get(texture) ?? null),
        contextLost: gl.isContextLost(),
      }
    }
  })
}

async function sampleModularRoom(page) {
  const sample = await canvas(page).evaluate(async (element) => {
    const gl = element.getContext('webgl2')
    if (!gl) throw new Error('Expected WebGL2')
    const extension = gl.getExtension('WEBGL_debug_renderer_info')
    const nextFrame = () => new Promise((resolve) => globalThis.requestAnimationFrame(resolve))
    const intervals = []
    const start = await nextFrame()
    const initial = globalThis.readModularGpuAudit(gl)
    let previous = start
    while (previous - start < 2500) {
      const current = await nextFrame()
      intervals.push(current - previous)
      previous = current
    }
    const final = globalThis.readModularGpuAudit(gl)
    intervals.sort((a, b) => a - b)
    globalThis.readLastModularContext = () => globalThis.readModularGpuAudit(gl)
    return {
      gpu: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      viewport: { width: globalThis.innerWidth, height: globalThis.innerHeight, dpr: globalThis.devicePixelRatio },
      canvas: { width: element.width, height: element.height },
      seconds: (previous - start) / 1000,
      samples: intervals.length,
      p50: intervals[Math.floor(intervals.length * 0.5)],
      p95: intervals[Math.floor(intervals.length * 0.95)],
      p99: intervals[Math.floor(intervals.length * 0.99)],
      drawCallsPerRaf: (final.draws - initial.draws) / intervals.length,
      renderTargets: final.targets,
    }
  })
  return { ...sample, ...(await readAtlasAudit(page)) }
}

test('measures original and modular Paper Dolls in Forest Entrance with 2 and 20 players', async ({ page, browser }, testInfo) => {
  test.setTimeout(90000)
  const fixture = await startBrowserFixtureServer()
  const peers = []
  let joinOptions
  const requests = []
  const hoodieRequests = []
  page.on('request', (request) => {
    if (request.url().includes('beginner-modular-body-atlas')) requests.push(request.url())
    if (request.url().includes('beginner-hoodie-01-atlas')) hoodieRequests.push(request.url())
  })
  try {
    await installAtlasAudit(page, atlasDimensions)
    await installModularGpuAudit(page)
    await page.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) => {
      joinOptions = route.request().postDataJSON()
      await route.fulfill({ json: await fixture.reserve(joinOptions) })
    })
    await page.goto(previewUrl + '&multiplayerDiagnostics=1&appearanceDiagnostics=1')
    await page.getByLabel('場景模式').selectOption('multiplayer')
    await expect(mapLabel(page)).toHaveText('Forest Entrance')
    await previewButton(page).click()
    await page.getByLabel('角色素材').selectOption('paper-doll')
    await expectCharacterTextures(page, undefined, 5)
    const reports = []
    let hoodieSample
    for (const players of [2, 20]) {
      while (peers.length < players - 1) peers.push(await fixture.joinPreviewPeer(joinOptions))
      await expect(page.getByLabel('同房角色數')).toHaveText(`同房 ${players} 人`)
      for (const modular of [false, true]) {
        await page.getByLabel('六片素體').setChecked(modular)
        await expect
          .poll(async () => {
            const state = await appearance(page)
            return [state?.local, ...(state?.remote ?? [])].filter(({ order } = {}) => order === (modular ? modularOrder : completeOrder))
              .length
          })
          .toBe(players)
        await previewButton(page).click()
        reports.push({ players, modular, ...(await sampleModularRoom(page)) })
        await previewButton(page).click()
      }
      if (players === 2) {
        await page.getByLabel('Clothing').selectOption('hoodie-01')
        await previewButton(page).click()
        await expect.poll(async () => (await appearance(page))?.local.order).toBe(dressedOrder)
        hoodieSample = await sampleModularRoom(page)
        await stage(page).focus()
        const actor = page.locator('.playground-canvas')
        const position = () => actor.evaluate((element) => Number(element.dataset.localPredictedX))
        const startX = await position()
        await page.keyboard.down('ArrowLeft')
        await expect.poll(async () => (await appearance(page))?.local).toMatchObject({ order: dressedOrder, pose: 'neutral' })
        await expect.poll(async () => (await appearance(page))?.remote[0]?.order).toBe(modularOrder)
        await expect.poll(position).toBeLessThan(startX - 65)
        await page.keyboard.up('ArrowLeft')
        await expect.poll(async () => (await appearance(page))?.local.pose).toBe('idle')
        await capture(page, testInfo, 'hoodie-multiplayer')
        await previewButton(page).click()
        await page.getByLabel('Clothing').selectOption('')
        await page.getByLabel('六片素體').uncheck()
      } else {
        await capture(page, testInfo, 'modular-20-players')
      }
    }
    expect(requests).toHaveLength(1)
    expect(hoodieRequests).toHaveLength(1)
    expect(hoodieSample.bitmaps.filter((id) => id === 'hoodie')).toEqual(['hoodie'])
    expect(hoodieSample.textures.filter((id) => id === 'hoodie')).toEqual(['hoodie'])
    expect(
      reports
        .filter(({ modular }) => modular)
        .every(
          ({ bitmaps, textures }) =>
            bitmaps.filter((id) => id === 'modular').length === 1 && textures.filter((id) => id === 'modular').length === 1
        )
    ).toBe(true)
    await Promise.all(peers.map((peer) => peer.leave()))
    await expect(page.getByLabel('同房角色數')).toHaveText('同房 1 人')
    expect((await appearance(page)).local.order).toBe(modularOrder)
    await page.getByRole('button', { name: '卸載場景' }).click()
    await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
    const afterUnload = await page.evaluate(() => globalThis.readLastModularContext())
    expect(afterUnload.targets).toEqual([])
    await writeFile(
      testInfo.outputPath('modular-room-performance.json'),
      JSON.stringify({ chromium: browser.version(), reports, hoodieSample, afterUnload }, null, 2) + '\n'
    )
  } finally {
    await Promise.allSettled(peers.map((peer) => peer.leave()))
    await fixture.close()
  }
})

test('keeps Hoodie 01 through landscape touch and map transfer', async ({ browser, baseURL }, testInfo) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 667, height: 375 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  })
  try {
    const page = await context.newPage()
    await installAtlasAudit(page, atlasDimensions)
    const requests = []
    page.on('request', (request) => {
      if (request.url().includes('beginner-hoodie-01-atlas')) requests.push(request.url())
    })
    await page.goto(previewUrl + '&appearanceDiagnostics=1')
    await expect(mapLabel(page)).toHaveText('Village')
    await previewButton(page).tap()
    await page.getByLabel('角色素材').selectOption('paper-doll')
    await page.getByLabel('六片素體').check()
    await page.getByLabel('Clothing').selectOption('hoodie-01')
    await expect.poll(async () => (await appearance(page))?.local.order).toBe(dressedOrder)
    await previewButton(page).tap()
    const touch = await context.newCDPSession(page)
    const right = page.getByRole('button', { name: '向右', exact: true })
    await right.scrollIntoViewIfNeeded()
    const { x, y, width, height } = await right.boundingBox()
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + width / 2, y: y + height / 2 }] })
    await expect(page.getByText('按 ↑／W 或點觸控 ↑ 進入傳送門')).toBeVisible()
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.getByRole('button', { name: '進入傳送門' }).tap()
    await expect(mapLabel(page)).toHaveText('Forest Entrance')
    await expect.poll(async () => (await appearance(page))?.local).toMatchObject({ order: dressedOrder, pose: 'idle' })
    await capture(page, testInfo, 'hoodie-mobile')
    await page.getByRole('button', { name: '跳躍' }).tap()
    await expect.poll(async () => (await appearance(page))?.local).toMatchObject({ order: dressedOrder, pose: 'neutral', frameIndex: 0 })
    await expect.poll(async () => (await appearance(page))?.local.pose).toBe('idle')
    expect(requests).toHaveLength(1)
    expect((await readAtlasAudit(page)).textures.filter((id) => id === 'hoodie')).toEqual(['hoodie'])
    await page.getByRole('button', { name: '卸載場景' }).tap()
    await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
  } finally {
    await context.close()
  }
})

test('Hair 01 and Face 01 appearance continuity during keyboard turns and movement', async ({ page }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, atlasDimensions)
  await page.goto('/?character=1&appearanceDiagnostics=1')
  await expect(canvas(page)).toBeVisible()
  await draw(30)
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  await expectCharacterTextures(page, draw, 5)
  await previewButton(page).click()
  await stage(page).focus()
  const samples = []
  async function record(step, ticks) {
    for (let index = 0; index < ticks; index++) {
      await draw(1)
      samples.push({ step, ...(await appearance(page)) })
    }
  }
  await record('idle', 2)
  for (const key of ['ArrowLeft', 'ArrowRight']) {
    await page.keyboard.down(key)
    await record(`tap-${key}`, 3)
    await page.keyboard.up(key)
    await record('released', 4)
  }
  await page.keyboard.down('ArrowLeft')
  await record('held-left', 12)
  await page.keyboard.up('ArrowLeft')
  for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowRight', 'ArrowLeft']) {
    await page.keyboard.down(key)
    await record(`alternating-${key}`, 2)
    await page.keyboard.up(key)
  }
  await record('stopped', 12)
  await page.keyboard.press('Space')
  await record('jump-and-land', 24)
  await page.keyboard.press('KeyJ')
  await record('attack-and-recover', 22)
  await writeFile(testInfo.outputPath('local-appearance.json'), JSON.stringify(samples, null, 2) + '\n')
  expect(samples.filter(({ local }) => local.renderState === 'run').map(({ local }) => local.facing)).toEqual(
    expect.arrayContaining(['left', 'right'])
  )
  expect(samples.at(-1).local.renderState).toBe('idle')
  expect(samples.map(({ local }) => local.renderState)).toEqual(expect.arrayContaining(['jump', 'fall', 'attack']))
  for (const { local, faceTextureAvailable, backHairTextureAvailable, frontHairTextureAvailable } of samples) {
    expect(faceTextureAvailable && backHairTextureAvailable && frontHairTextureAvailable).toBe(true)
    expect(local).toMatchObject(completeAppearance)
    if (local.renderState !== 'idle') {
      expect(local).toMatchObject({ pose: 'neutral', frameIndex: 0, attachments: samples[0].local.attachments })
    }
  }
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
})

test('Paper Doll switches Hair and Face without restarting playback or growing atlas resources', async ({ page }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, atlasDimensions)
  const requests = []
  page.on('request', (request) => {
    if (/beginner-(?:face|back-hair|front-hair)/.test(request.url())) requests.push(new URL(request.url()).pathname)
  })
  await page.goto('/?character=1&appearanceDiagnostics=1')
  await expect(canvas(page)).toBeVisible()
  await draw(30)
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  await expectCharacterTextures(page, draw, 5)
  const hair = page.getByLabel('Hair', { exact: true })
  const face = page.getByLabel('Face', { exact: true })
  const facing = page.getByLabel('本機角色朝向')
  const frame = page.getByLabel('動畫幀')
  const local = async () => (await appearance(page)).local
  await expect(hair).toHaveValue('red-01')
  await expect(face).toHaveValue('face-01')
  await draw(14)
  expect(await local()).toMatchObject({ frameIndex: 1, order: completeOrder })
  await hair.selectOption('')
  await draw(0)
  expect(await local()).toMatchObject({ frameIndex: 1, order: 'baseBody → face' })
  await draw(12)
  await face.selectOption('')
  await draw(0)
  expect(await local()).toMatchObject({ frameIndex: 2, order: 'baseBody' })

  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await facing.selectOption('right')
  await hair.selectOption('red-01')
  await draw(20)
  expect(await local()).toMatchObject({ frameIndex: 2, order: 'backHair → baseBody → frontHair', facing: 'right' })
  await frame.selectOption('3')
  await face.selectOption('face-01')
  await draw(0)
  expect(await local()).toMatchObject({ frameIndex: 3, order: completeOrder, facing: 'right' })
  await capture(page, testInfo, 'red-01-with-face')
  const before = await readAtlasAudit(page)
  for (let index = 0; index < 100; index++) {
    const enabled = index % 2 === 0
    await hair.selectOption(enabled ? '' : 'red-01')
    await face.selectOption(enabled ? '' : 'face-01')
    await draw(0)
    expect(await local()).toMatchObject({ frameIndex: 3, order: enabled ? 'baseBody' : completeOrder, facing: 'right' })
  }
  const after = await readAtlasAudit(page)
  expect(after).toEqual(before)
  expect(requests).toHaveLength(3)
  expect(new Set(requests).size).toBe(3)
  await facing.selectOption('left')
  await hair.selectOption('')
  await face.selectOption('')
  await draw(0)
  await capture(page, testInfo, 'no-hair-or-face')
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
  await writeFile(
    testInfo.outputPath('appearance-switching.json'),
    JSON.stringify(
      {
        iterations: 100,
        before,
        after,
        requests,
        afterUnload: await readAtlasAudit(page),
      },
      null,
      2
    ) + '\n'
  )
})

async function expectCharacterTextures(page, draw = () => {}, count = 1) {
  await expect
    .poll(async () => {
      await draw(0)
      const audit = await readAtlasAudit(page)
      return Object.values(audit).map((ids) => ids.filter((id) => id === 'character').length)
    })
    .toEqual([count, count])
}

async function capture(page, testInfo, filename) {
  return page.screenshot({ path: testInfo.outputPath(filename + '.png'), scale: 'device', fullPage: true })
}

async function avatarPixels(page, map, target, positions, checkFoot = false, checkHair = false) {
  const surface = canvas(page)
  const { width, height } = await surface.boundingBox()
  const center = { x: target.x + bodySize.width / 2, y: target.y + bodySize.height / 2 }
  const camera = followCamera(center, map.bounds, { width, height })
  const feet = positions.map((position) => ({
    x: Math.round((position.x + bodySize.width / 2 - camera.origin.x) * camera.scale),
    y: Math.round((position.y + bodySize.height - camera.origin.y) * camera.scale),
  }))
  const png = await surface.screenshot({ scale: 'css' })
  return page.evaluate(
    async ({ png, feet, scale, checkFoot, checkHair }) => {
      const source = await globalThis.fetch(`data:image/png;base64,${png}`)
      const bitmap = await globalThis.createImageBitmap(await source.blob())
      const ctx = new globalThis.OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      ctx.drawImage(bitmap, 0, 0)
      bitmap.close()
      return feet.map(({ x, y }) => {
        const head = ctx.getImageData(
          x - Math.round(20 * scale),
          y - Math.round(85 * scale),
          Math.round(40 * scale),
          Math.round((checkHair ? 53 : 28) * scale)
        )
        let skinPixels = 0
        let hairPixels = 0
        for (let i = 0; i < head.data.length; i += 4) {
          const [red, green, blue] = head.data.subarray(i, i + 3)
          if (red > 229 && green > 188 && red - green >= 6 && blue > green - 24 && blue <= green + 4) skinPixels++
          if (red > 120 && red > green + 45 && blue > green + 8) hairPixels++
        }
        const foot = ctx.getImageData(x - 2, y - 2, 5, 5)
        const marked = foot.data.some((red, i) => i % 4 === 0 && red > 240 && foot.data[i + 1] > 195 && foot.data[i + 2] < 140)
        return skinPixels > 25 && (!checkFoot || marked) && (!checkHair || hairPixels > 25)
      })
    },
    { png: png.toString('base64'), feet, scale: camera.scale, checkFoot, checkHair }
  )
}

async function recordLiveFps(page, browser, testInfo, name) {
  await canvas(page).scrollIntoViewIfNeeded()
  const sample = await canvas(page).evaluate(async (element) => {
    const gl = element.getContext('webgl2') ?? element.getContext('webgl')
    const debug = gl?.getExtension('WEBGL_debug_renderer_info')
    const intervals = []
    const next = () => new Promise((resolve) => globalThis.requestAnimationFrame(resolve))
    const start = await next()
    let previous = start
    while (previous - start < 5000) {
      const now = await next()
      intervals.push(now - previous)
      previous = now
    }
    intervals.sort((a, b) => a - b)
    return {
      renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
      viewport: { width: globalThis.innerWidth, height: globalThis.innerHeight, dpr: globalThis.devicePixelRatio },
      canvas: { width: element.clientWidth, height: element.clientHeight },
      seconds: (previous - start) / 1000,
      samples: intervals.length,
      fps: (intervals.length * 1000) / (previous - start),
      p50Ms: intervals[Math.floor(intervals.length * 0.5)],
      p95Ms: intervals[Math.floor(intervals.length * 0.95)],
    }
  })
  expect(sample.samples).toBeGreaterThan(0)
  await writeFile(testInfo.outputPath(name + '.json'), JSON.stringify({ chromium: browser.version(), ...sample }, null, 2) + '\n')
}

test('compares character modes and preserves Base Body facing and footing across three round trips', async ({ page }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, atlasDimensions)
  const requested = []
  const errors = []
  page.on('request', (request) => {
    if (texturePattern.test(request.url())) requested.push(request.url())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(previewUrl)
  await expect(canvas(page)).toBeVisible()
  const original = await canvas(page).elementHandle()
  const plan = createWalkthrough()
  let played = 0
  let held = 0

  async function play() {
    await stage(page).focus()
    for (let index = played; index < plan.trace.length;) {
      const { moveX = 0, jumpPressed, portalPressed } = plan.trace[index].input
      if (held !== moveX) {
        if (held) await page.keyboard.up(held < 0 ? 'ArrowLeft' : 'ArrowRight')
        if (moveX) await page.keyboard.down(moveX < 0 ? 'ArrowLeft' : 'ArrowRight')
        held = moveX
      }
      if (jumpPressed) await page.keyboard.press('Space')
      if (portalPressed) await page.keyboard.press('ArrowUp')
      let end = index + 1
      while (end < plan.trace.length) {
        const next = plan.trace[end].input
        if ((next.moveX ?? 0) !== moveX || next.jumpPressed || next.portalPressed) break
        end++
      }
      await draw(end - index)
      index = end
    }
    played = plan.trace.length
  }

  async function captureStand(name, feetY, foot = false) {
    expect(plan.feetY()).toBe(feetY)
    await expect(hud(page)).toContainText('待機')
    const { position } = plan.player()
    expect(await avatarPixels(page, plan.map(), position, [position], foot)).toEqual([true])
    await capture(page, testInfo, name)
  }

  function transfer(destination) {
    plan.approach('p_to_' + destination)
    plan.advance({ portalPressed: true })
    plan.advance()
  }

  await expectCharacterTextures(page, draw)
  expect(requested).toHaveLength(1)
  expect(requested[0]).toContain('/beginner-base-body-atlas.')
  await expect(mapLabel(page)).toHaveText('Village')
  await captureStand('village', plan.feetY())
  await previewButton(page).click()
  const mode = page.getByLabel('角色素材')
  const height = page.getByLabel('角色高度')
  await expect(mode).toHaveValue('base-body')
  await expect(height).toHaveValue('80')
  expect(await height.locator('option').allTextContents()).toEqual(['48', '56', '64', '72', '80', '90'])
  await mode.selectOption('character-master')
  await expect(height).toHaveValue('64')
  await expectCharacterTextures(page, draw, 2)
  await previewButton(page).click()
  await capture(page, testInfo, 'village-character-master')
  await previewButton(page).click()

  // Restore Base Body before testing gameplay.
  await mode.selectOption('base-body')
  await expect(height).toHaveValue('80')
  await previewButton(page).click()

  transfer('m1')
  await play()
  await expect(mapLabel(page)).toHaveText('Forest Entrance')
  await expect
    .poll(async () => {
      await draw(0)
      return (await readAtlasAudit(page)).textures.filter((id) => id === 'parallax' || id === 'terrain')
    })
    .toEqual(['parallax', 'parallax', 'parallax', 'parallax', 'terrain'])
  await captureStand('forest-desktop', 896)
  plan.walkTo(420)
  plan.advance()
  await play()
  await captureStand('forest-slime-right', 896)

  await previewButton(page).click()
  await height.selectOption('64')
  await previewButton(page).click()
  await draw(0)
  await capture(page, testInfo, 'forest-slime-64')

  await previewButton(page).click()
  await height.selectOption('90')
  await page.getByLabel('本機角色朝向').selectOption('left')
  await previewButton(page).click()
  await draw(0)
  await captureStand('forest-slime-left', 896)
  await previewButton(page).click()
  await page.getByLabel('角色碰撞框').check()
  await page.getByLabel('腳底錨點').check()
  await page.getByLabel('本機角色朝向').selectOption('gameplay')
  await previewButton(page).click()
  await draw(0)
  await captureStand('forest-collision', 896, true)

  plan.walkTo(460)
  plan.hop()
  plan.advance()
  await play()
  await captureStand('forest-thin', 824, true)
  plan.walkTo(510)
  plan.hop(1)
  plan.settle()
  plan.advance()
  await play()
  await captureStand('forest-thick', 816, true)

  for (let iteration = 0; iteration < 3; iteration++) {
    if (iteration > 0) {
      transfer('m1')
      await play()
      await expect(mapLabel(page)).toHaveText('Forest Entrance')
      await expectCharacterTextures(page, draw, 2)
    }
    transfer('village')
    await play()
    await expect(mapLabel(page)).toHaveText('Village')
    await expectCharacterTextures(page, draw, 2)
    expect(await original.evaluate((element) => element.isConnected)).toBe(true)
    expect((await readAtlasAudit(page)).bitmaps).not.toContain('terrain')
  }
  expect(requested.map((url) => texturePattern.exec(url)?.[0]).sort()).toEqual(
    characterManifest.atlases
      .filter(({ id }) => /beginner-(?:static|base-body)-atlas/.test(id))
      .map(({ id, sha256 }) => `/game-assets/${id}.${sha256.slice(0, 16)}.png`)
      .sort()
  )
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect(canvas(page)).toHaveCount(0)
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
  expect(errors).toEqual([])
})

test('loads default Paper Doll assets without preview and remains playable when body atlases are unavailable', async ({ page }) => {
  const draw = await installFrameClock(page)
  const requests = new Set()
  const errors = []

  page.on('pageerror', (error) => {
    errors.push(error.message)
  })

  const bodyAtlasPattern = /\/game-assets\/beginner-(?:base-body(?:-idle)?|modular-body)-atlas\.[a-f0-9]{16}\.png$/

  await page.route(bodyAtlasPattern, (route) => {
    requests.add(new URL(route.request().url()).pathname)

    return route.fulfill({
      status: 404,
      body: 'Asset unavailable',
    })
  })

  // 正常遊戲即使沒有開啟 Preview，也應嘗試載入角色素材。
  await page.goto('/?parallax=1')

  await expect(canvas(page)).toBeVisible()
  await expect(previewButton(page)).toHaveCount(0)

  await expect
    .poll(async () => {
      await draw(0)

      return requests.size
    })
    .toBe(3)

  // 開啟診斷功能，確認載入失敗後使用 Vector Fallback。
  requests.clear()

  await page.goto(previewUrl + '&appearanceDiagnostics=1')

  await expect(canvas(page)).toBeVisible()
  await previewButton(page).click()

  await page.getByLabel('角色素材').selectOption('paper-doll')

  await page.getByLabel('六片素體').check()

  await previewButton(page).click()

  await expect
    .poll(async () => {
      await draw(0)

      return requests.size
    })
    .toBe(3)

  await expect
    .poll(async () => {
      await draw(0)

      return (await appearance(page))?.local?.pose
    })
    .toBe('vector')

  // 確認素材載入失敗不影響玩家操作。
  await stage(page).focus()
  await page.keyboard.down('ArrowRight')

  try {
    await draw(5)
    await expect(hud(page)).toContainText('跑步')
  } finally {
    await page.keyboard.up('ArrowRight')
  }

  expect(errors).toEqual([])
})

test('Modular Body V2 loads on selection and keeps its neutral pose in Village and Forest Entrance', async ({ page }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, { '741x240': 'v2', '512x128': 'staff-flame' })
  const requests = []
  page.on('request', (request) => {
    if (/\/game-assets\/(?:beginner-.*|staff-flame-01|thorn-staff-01)-atlas\./.test(request.url())) {
      requests.push(new URL(request.url()).pathname)
    }
  })
  await page.goto(previewUrl + '&appearanceDiagnostics=1')
  const original = await canvas(page).elementHandle()
  await expect
    .poll(async () => {
      await draw(2)
      return mapLabel(page).textContent()
    })
    .toBe('Village')
  const v2Requests = () => requests.filter((path) => path.includes('beginner-v2-atlas.'))
  expect(v2Requests()).toEqual([])
  await previewButton(page).click()
  const mode = page.getByLabel('角色素材')
  const height = page.getByLabel('角色高度')
  const facing = page.getByLabel('本機角色朝向')
  const hair = page.getByRole('combobox', { name: 'Hair', exact: true })
  const face = page.getByRole('combobox', { name: 'Face', exact: true })
  await mode.selectOption('modular-v2')
  await expect(height).toHaveValue('180')
  await expect(height.locator('option')).toHaveText(['80', '100', '120', '150', '180'])
  await expect(hair).toHaveValue('lavender-long-01')
  await expect(face).toHaveValue('lavender-face-01')
  await page.getByLabel('腳底錨點').check()
  await facing.selectOption('right')
  const bareOrder = 'head → farArm → farLeg → nearLeg → torso → nearArm'
  const neutral = { pose: 'neutral', frameIndex: 0, order: `backHair → ${bareOrder} → face → frontHair`, faceVisible: true }
  async function sample(ticks = 0) {
    await draw(ticks)
    return (await appearance(page))?.local
  }
  await expect.poll(() => sample()).toMatchObject({ ...neutral, facing: 'right' })
  await face.selectOption('')
  expect(await sample()).toMatchObject({
    order: `backHair → ${bareOrder} → frontHair`,
    faceVisible: false,
    backHairVisible: true,
    frontHairVisible: true,
  })
  await face.selectOption('lavender-face-01')
  await hair.selectOption('')
  expect(await sample()).toMatchObject({
    order: `${bareOrder} → face`,
    faceVisible: true,
    backHairVisible: false,
    frontHairVisible: false,
  })
  await hair.selectOption('lavender-long-01')
  expect(await sample()).toMatchObject(neutral)
  await previewButton(page).click()
  await capture(page, testInfo, 'v2-village-right-180')
  expect(v2Requests()).toHaveLength(1)
  expect(requests.every((path) => /beginner-(?:base-body|v2)-atlas\./.test(path))).toBe(true)

  const plan = createWalkthrough()
  plan.approach('p_to_m1')
  plan.advance({ portalPressed: true })
  plan.advance()
  await stage(page).focus()
  let held = 0
  for (const { input } of plan.trace) {
    const move = input.moveX ?? 0
    if (move !== held) {
      if (held) await page.keyboard.up(held < 0 ? 'ArrowLeft' : 'ArrowRight')
      if (move) await page.keyboard.down(move < 0 ? 'ArrowLeft' : 'ArrowRight')
      held = move
    }
    if (input.jumpPressed) await page.keyboard.press('Space')
    if (input.portalPressed) await page.keyboard.press('ArrowUp')
    await draw(1)
  }
  await expect(mapLabel(page)).toHaveText('Forest Entrance')
  await previewButton(page).click()
  await height.selectOption('120')
  await facing.selectOption('left')
  await previewButton(page).click()
  expect(await sample()).toMatchObject({ ...neutral, facing: 'left' })
  await capture(page, testInfo, 'v2-forest-left-120')
  await stage(page).focus()
  await sample(10)
  await page.keyboard.press('Space')
  expect(await sample(2)).toMatchObject({ ...neutral, renderState: 'jump' })
  await sample(40)
  await page.keyboard.press('KeyJ')
  expect(await sample(2)).toMatchObject({ ...neutral, renderState: 'attack' })
  await sample(30)

  await previewButton(page).click()
  await mode.selectOption('paper-doll')
  await expect(height).toHaveValue('80')
  await expect(hair).toHaveValue('red-01')
  await expect.poll(() => sample()).toMatchObject(completeAppearance)
  await page.getByRole('combobox', { name: '姿勢', exact: true }).selectOption('staff-cast')
  await page.getByLabel('Staff Frame').selectOption('0')
  await expect
    .poll(async () => {
      await sample()
      return (await readAtlasAudit(page)).textures
    })
    .toContain('staff-flame')
  await mode.selectOption('modular-v2')
  await expect(height).toHaveValue('180')
  expect(await sample()).toMatchObject(neutral)
  expect(v2Requests()).toHaveLength(1)
  expect(await original.evaluate((element) => element.isConnected)).toBe(true)
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
})

test('Modular Body V2 keeps landscape touch playable when its atlas is missing', async ({ browser, baseURL }) => {
  const mobile = await browser.newPage({ baseURL, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })
  try {
    const draw = await installFrameClock(mobile)
    const atlas = /\/game-assets\/beginner-v2-atlas\./
    await mobile.route(atlas, (route) => route.fulfill({ status: 404, body: 'Asset unavailable' }))
    await mobile.goto(previewUrl + '&appearanceDiagnostics=1')
    await expect(canvas(mobile)).toBeVisible()
    await draw(2)
    await previewButton(mobile).tap()
    await mobile.getByLabel('角色素材').selectOption('modular-v2')
    const failure = mobile.waitForResponse(atlas)
    await draw(0)
    expect((await failure).status()).toBe(404)
    await previewButton(mobile).tap()
    const jump = mobile.getByRole('button', { name: '跳躍' })
    await jump.scrollIntoViewIfNeeded()
    const { x, y, width, height } = await jump.boundingBox()
    const touch = await mobile.context().newCDPSession(mobile)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + width / 2, y: y + height / 2 }] })
    await draw(4)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    expect((await appearance(mobile)).local).toMatchObject({ pose: 'vector', renderState: 'jump' })
  } finally {
    await mobile.close()
  }
})

test('Animated Base Body defaults to 0.5x and exposes pause, frame, speed and attachment controls', async ({ page }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, atlasDimensions)
  await page.goto('/?character=1')
  await expect(canvas(page)).toBeVisible()
  await draw(2)
  await expect(mapLabel(page)).toHaveText('Village')
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('animated-base-body')
  await expect(page.getByLabel('角色高度')).toHaveValue('80')
  await expect(page.getByLabel('播放速度')).toHaveValue('0.5')
  await expectCharacterTextures(page, draw, 2)
  await draw(30)
  await expect(hud(page)).toContainText('待機')
  const snapshot = async () => {
    const { x, y, width, height } = await canvas(page).boundingBox()
    return page.screenshot({ clip: { x: x + width / 2 - 60, y: y + height / 2, width: 120, height: height / 2 } })
  }
  const frameSelect = page.getByLabel('動畫幀')
  const selectFrame = async (index) => {
    await frameSelect.selectOption(String(index))
    await draw(0)
    return snapshot()
  }
  const peak = await selectFrame(2)
  const inhale = await selectFrame(1)
  const neutral = await selectFrame(0)
  expect(peak.equals(neutral)).toBe(false)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await draw(3)
  const frames = [neutral, inhale, peak, inhale, neutral]
  for (const expected of frames) {
    expect((await snapshot()).equals(expected)).toBe(true)
    await draw(12)
  }
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await draw(0)
  const paused = await snapshot()
  await draw(12)
  expect((await snapshot()).equals(paused)).toBe(true)
  expect((await selectFrame(2)).equals(peak)).toBe(true)
  await page.getByLabel('播放速度').selectOption('2')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await draw(4)
  expect((await snapshot()).equals(inhale)).toBe(true)
  await page.getByLabel('掛載點').check()
  await draw(0)
  expect((await snapshot()).equals(inhale)).toBe(false)
  await capture(page, testInfo, 'animated-idle-controls')
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
})

test('Paper Doll captures four frames, verifies mirrored diagnostic pixels and handles missing layers', async ({ page }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, atlasDimensions)
  const host = page.locator('.playground-canvas')
  const order = () => host.getAttribute('data-paper-doll-order')
  await page.goto('/?character=1')
  await expect(canvas(page)).toBeVisible()
  await draw(2)
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  await page.getByLabel('測試外觀圖層').check()
  await page.getByLabel('圖層順序').check()
  await page.getByLabel('腳底錨點').check()
  await expectCharacterTextures(page, draw, 3)
  const frame = page.getByLabel('動畫幀')
  const facing = page.getByLabel('本機角色朝向')
  await facing.selectOption('left')
  const plan = createWalkthrough()
  const { position } = plan.player()
  const bounds = await canvas(page).boundingBox()
  const center = { x: position.x + bodySize.width / 2, y: position.y + bodySize.height / 2 }
  const camera = followCamera(center, plan.map().bounds, bounds)
  const footX = (center.x - camera.origin.x) * camera.scale
  const footY = (position.y + bodySize.height - camera.origin.y) * camera.scale
  const radius = Math.ceil(74 * camera.scale)
  const left = Math.round(bounds.x + footX) - radius
  const top = Math.round(bounds.y + footY - 100 * camera.scale)
  const clip = { x: left, y: top, width: radius * 2, height: Math.ceil(115 * camera.scale) }
  const { idlePose } = characterManifest.atlases.find(({ id }) => id === 'beginner-base-body-idle-atlas').sprites[0]
  async function snapshot(name, frameIndex) {
    const anchor = idlePose.clips.idle.frames[frameIndex]?.attachments.face
    const scale = idlePose.worldUnitsPerPixel * camera.scale
    const face = anchor && {
      x: Math.floor(bounds.x + footX - left + (anchor.x - idlePose.pivotPx.x) * scale),
      y: Math.floor(bounds.y + footY - top + (anchor.y - idlePose.pivotPx.y) * scale),
    }
    const png = await page.screenshot({ clip, scale: 'css', path: testInfo.outputPath(name + '.png') })
    return page.evaluate(
      async ({ png, face }) => {
        const blob = await (await globalThis.fetch('data:image/png;base64,' + png)).blob()
        const bitmap = await globalThis.createImageBitmap(blob)
        const ctx = new globalThis.OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
        ctx.drawImage(bitmap, 0, 0)
        bitmap.close()
        const { width, height } = ctx.canvas
        const { data } = ctx.getImageData(0, 0, width, height)
        const colors = [
          [57, 137, 255],
          [48, 250, 148],
          [237, 66, 207],
        ]
        const boxes = colors.map((color) => {
          let minX = width,
            maxX = -1,
            minY = height,
            maxY = -1
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              const offset = 4 * (y * width + x)
              if (color.every((value, channel) => Math.abs(data[offset + channel] - value) < 5)) {
                minX = Math.min(minX, x)
                maxX = Math.max(maxX, x)
                minY = Math.min(minY, y)
                maxY = Math.max(maxY, y)
              }
            }
          }
          return maxX < 0 ? null : { minX, maxX, minY, maxY }
        })
        const faceOffset = face && 4 * (face.y * width + face.x)
        const faceColor =
          faceOffset === undefined
            ? -1
            : colors.findIndex((color) => color.every((value, channel) => Math.abs(data[faceOffset + channel] - value) < 16))
        return { boxes, faceColor }
      },
      { png: png.toString('base64'), face }
    )
  }
  const all = 'backHair → baseBody → face → frontHair'
  const frames = []
  for (const [index, layers] of [all, all, 'backHair → baseBody → frontHair → face', 'backHair → baseBody → face'].entries()) {
    await frame.selectOption(String(index))
    await draw(0)
    expect(await order()).toBe(`F${index} · ${layers}`)
    const { boxes, faceColor } = await snapshot(`paper-doll-frame-${index}`, index)
    frames.push(boxes)
    expect(boxes.map(Boolean)).toEqual([true, true, index !== 3])
    expect(faceColor).toBe(index < 2 ? 2 : 1)
  }
  expect(frames[2][0].minY).toBeLessThan(frames[0][0].minY)
  expect(frames[2][2].minY).toBeLessThan(frames[0][2].minY)
  await frame.selectOption('0')
  await facing.selectOption('right')
  await draw(0)
  const { boxes: flipped } = await snapshot('paper-doll-right')
  const pivot = bounds.x + footX - left - 0.5
  const residuals = []
  for (const [index, flippedPart] of flipped.entries()) {
    const part = frames[0][index]
    const x = [flippedPart.maxX + part.minX - 2 * pivot, flippedPart.minX + part.maxX - 2 * pivot]
    const y = [flippedPart.minY - part.minY, flippedPart.maxY - part.maxY]
    expect(x.every((value) => Math.abs(value) <= 2)).toBe(true)
    expect(y.every((value) => Math.abs(value) <= 1)).toBe(true)
    residuals.push({ x, y })
  }
  await writeFile(testInfo.outputPath('diagnostic-mirror-raster.json'), JSON.stringify({ pivot, residuals }, null, 2) + '\n')
  await page.getByLabel('掛載點').check()
  await draw(0)
  await capture(page, testInfo, 'paper-doll-controls')
  await page.getByLabel('測試外觀圖層').uncheck()
  await page.getByLabel('Face 01 圖層').uncheck()
  await page.getByLabel('Back Hair 圖層').uncheck()
  await page.getByLabel('Front Hair 圖層').uncheck()
  await draw(0)
  expect(await order()).toBe('F0 · baseBody')
  expect((await snapshot('paper-doll-base-only')).boxes).toEqual([null, null, null])
  await page.getByLabel('測試外觀圖層').check()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await draw(2)
  expect(await order()).toBe(`F0 · ${all}`)
  await draw(12)
  expect(await order()).toBe(`F1 · ${all}`)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await draw(24)
  expect(await order()).toBe(`F1 · ${all}`)
  await page.getByLabel('播放速度').selectOption('2')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await draw(3)
  expect(await order()).toBe('F2 · backHair → baseBody → frontHair → face')
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
})

test('Hair 01 and Face 01 calibrate independently and capture Idle and mirror comparisons', async ({ page, context }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, atlasDimensions)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/?character=1')
  await expect(canvas(page)).toBeVisible()
  await draw(30)
  await previewButton(page).click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  await expect(page.getByLabel('角色高度')).toHaveValue('80')
  await expect(page.getByLabel('播放速度')).toHaveValue('0.5')
  await expect(page.getByLabel('測試外觀圖層')).not.toBeChecked()
  await expectCharacterTextures(page, draw, 5)
  const hair = page.getByLabel('Back Hair 圖層')
  const frontHair = page.getByLabel('Front Hair 圖層')
  await hair.uncheck()
  await frontHair.uncheck()
  await page.getByLabel('圖層順序').check()
  await page.getByText('Face 01 校正', { exact: true }).click()
  const xSlider = page.getByRole('slider', { name: '水平偏移 X' })
  const ySlider = page.getByRole('slider', { name: '垂直偏移 Y' })
  const scaleSlider = page.getByRole('slider', { name: '等比縮放' })
  await expect(xSlider).toHaveValue('5.5')
  await expect(ySlider).toHaveValue('27.5')
  await expect(scaleSlider).toHaveValue('1.3')
  await xSlider.fill('0')
  await ySlider.fill('0')
  await scaleSlider.fill('1')
  const { position } = createWalkthrough().player()
  const bounds = await canvas(page).boundingBox()
  const center = { x: position.x + bodySize.width / 2, y: position.y + bodySize.height / 2 }
  const camera = followCamera(center, mapById.get('village').bounds, bounds)
  const footX = bounds.x + (center.x - camera.origin.x) * camera.scale
  const footY = bounds.y + (position.y + bodySize.height - camera.origin.y) * camera.scale
  const clip = { x: Math.round(footX) - 66, y: Math.round(footY) - 95, width: 132, height: 114 }
  const frame = page.getByLabel('動畫幀')
  const facing = page.getByLabel('本機角色朝向')
  const face = page.getByLabel('Face 01 圖層')
  const host = page.locator('.playground-canvas')
  const readOrder = () => host.getAttribute('data-paper-doll-order')
  const captureActor = async (name) => page.screenshot({ clip, scale: 'css', ...(name && { path: testInfo.outputPath(name + '.png') }) })
  const difference = async (first, second) =>
    page.evaluate(
      async ([first, second]) => {
        async function pixels(png) {
          const blob = await (await globalThis.fetch('data:image/png;base64,' + png)).blob()
          const image = await globalThis.createImageBitmap(blob)
          const ctx = new globalThis.OffscreenCanvas(image.width, image.height).getContext('2d')
          ctx.drawImage(image, 0, 0)
          image.close()
          return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height)
        }
        const [withFace, body] = await Promise.all([pixels(first), pixels(second)])
        const { width, height, data } = withFace
        let minX = width,
          minY = height,
          maxX = -1,
          maxY = -1,
          count = 0
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const offset = (y * width + x) * 4
            if ([0, 1, 2].every((channel) => Math.abs(data[offset + channel] - body.data[offset + channel]) < 18)) continue
            minX = Math.min(minX, x)
            minY = Math.min(minY, y)
            maxX = Math.max(maxX, x)
            maxY = Math.max(maxY, y)
            count++
          }
        }
        return { minX, minY, maxX, maxY, count }
      },
      [first, second].map((png) => png.toString('base64'))
    )
  await facing.selectOption('left')
  const frames = []
  let neutralBody
  for (const index of [0, 1, 2, 3]) {
    await frame.selectOption(String(index))
    await draw(0)
    expect(await readOrder()).toBe(`F${index} · baseBody → face`)
    const full = await captureActor(`face-01-frame-${index}`)
    await face.uncheck()
    await draw(0)
    const body = await captureActor(index === 0 ? 'face-01-body' : undefined)
    if (index === 0) neutralBody = body
    expect(await readOrder()).toBe(`F${index} · baseBody`)
    frames.push(await difference(full, body))
    await face.check()
  }
  expect(frames.every(({ count }) => count > 85)).toBe(true)
  expect(Math.abs(frames[2].minY - frames[0].minY + 3 * 0.3125 * camera.scale)).toBeLessThan(1.1)
  await frame.selectOption('0')
  await facing.selectOption('right')
  await draw(0)
  const rightFace = await captureActor('face-01-right')
  await face.uncheck()
  await draw(0)
  const right = await difference(rightFace, await captureActor())
  await face.check()
  const pivot = footX - clip.x - 0.5
  const residual = {
    x: [right.maxX + frames[0].minX - 2 * pivot, right.minX + frames[0].maxX - 2 * pivot],
    y: [right.minY - frames[0].minY, right.maxY - frames[0].maxY],
  }
  expect(residual.x.every((value) => Math.abs(value) <= 2)).toBe(true)
  expect(residual.y.every((value) => Math.abs(value) <= 1)).toBe(true)
  await writeFile(
    testInfo.outputPath('face-mirror-raster.json'),
    JSON.stringify({ cameraScale: camera.scale, pivot, frames, right, residual }, null, 2) + '\n'
  )
  await facing.selectOption('left')
  await xSlider.fill('10.5')
  await ySlider.fill('-6')
  await draw(0)
  const translated = await difference(await captureActor(), neutralBody)
  expect(Math.abs(translated.minX - frames[0].minX - 10.5 * 0.3125 * camera.scale)).toBeLessThan(1.5)
  expect(Math.abs(translated.minY - frames[0].minY + 6 * 0.3125 * camera.scale)).toBeLessThan(1.5)
  await page.getByRole('slider', { name: '等比縮放' }).fill('1.2')
  await page.getByRole('button', { name: '複製校正 JSON' }).click()
  await expect.poll(() => page.evaluate(() => globalThis.navigator.clipboard.readText())).toBe('{"xPx":10.5,"yPx":-6,"scale":1.2}')
  await face.uncheck()
  await draw(0)
  expect((await captureActor()).equals(neutralBody)).toBe(true)
  await face.check()
  await page.getByRole('button', { name: '重置校正' }).click()
  await expect(xSlider).toHaveValue('5.5')
  await expect(ySlider).toHaveValue('27.5')
  await expect(scaleSlider).toHaveValue('1.3')
  await page.getByText('Face 01 校正', { exact: true }).click()
  await hair.check()
  await page.getByText('Back Hair 校正', { exact: true }).click()
  await expect(xSlider).toHaveValue('-37.5')
  await expect(ySlider).toHaveValue('6.5')
  await expect(scaleSlider).toHaveValue('1.18')
  await xSlider.fill('33.5')
  await ySlider.fill('-18.5')
  await scaleSlider.fill('1.15')
  const readClipboard = () => page.evaluate(() => globalThis.navigator.clipboard.readText())
  await page.getByRole('button', { name: '複製校正 JSON', exact: true }).click()
  await expect.poll(readClipboard).toBe('{"xPx":33.5,"yPx":-18.5,"scale":1.15}')
  await page.getByRole('button', { name: '重置校正' }).click()
  await expect(xSlider).toHaveValue('-37.5')
  await expect(ySlider).toHaveValue('6.5')
  await expect(scaleSlider).toHaveValue('1.18')
  await page.getByText('Back Hair 校正', { exact: true }).click()

  await frontHair.check()
  const frontFrames = []
  const backFrames = []
  for (const index of [0, 1, 2, 3]) {
    await frame.selectOption(String(index))
    await draw(0)
    expect(await readOrder()).toBe(`F${index} · ${completeOrder}`)
    const full = await captureActor(`front-hair-01-frame-${index}`)
    await frontHair.uncheck()
    await draw(0)
    expect(await readOrder()).toBe(`F${index} · backHair → baseBody → face`)
    const withoutFront = await captureActor()
    frontFrames.push(await difference(full, withoutFront))
    await hair.uncheck()
    await draw(0)
    expect(await readOrder()).toBe(`F${index} · baseBody → face`)
    backFrames.push(await difference(withoutFront, await captureActor()))
    await hair.check()
    await frontHair.check()
  }
  expect(frontFrames.every(({ count }) => count > 350)).toBe(true)
  expect(backFrames.every(({ count }) => count > 90)).toBe(true)
  expect(Math.abs(backFrames[2].minY - backFrames[0].minY + 3 * 0.3125 * camera.scale)).toBeLessThan(1.1)
  expect(Math.abs(frontFrames[2].minY - frontFrames[0].minY + 3 * 0.3125 * camera.scale)).toBeLessThan(1.1)
  await frame.selectOption('0')
  await facing.selectOption('right')
  await draw(0)
  const rightHair = await captureActor('front-hair-01-right')
  await frontHair.uncheck()
  await draw(0)
  const rightWithoutFront = await captureActor()
  const flipped = await difference(rightHair, rightWithoutFront)
  await hair.uncheck()
  await draw(0)
  const rightBack = await difference(rightWithoutFront, await captureActor())
  await hair.check()
  await frontHair.check()
  for (const [part, frames, right] of [
    ['front', frontFrames, flipped],
    ['back', backFrames, rightBack],
  ]) {
    const residual = {
      x: [right.maxX + frames[0].minX - 2 * pivot, right.minX + frames[0].maxX - 2 * pivot],
      y: [right.minY - frames[0].minY, right.maxY - frames[0].maxY],
    }
    expect(residual.x.every((value) => Math.abs(value) <= 2)).toBe(true)
    expect(residual.y.every((value) => Math.abs(value) <= 1)).toBe(true)
    await writeFile(
      testInfo.outputPath(`${part}-hair-mirror-raster.json`),
      JSON.stringify({ cameraScale: camera.scale, pivot, frames, right, residual }, null, 2) + '\n'
    )
  }

  await facing.selectOption('left')
  await hair.uncheck()
  await draw(0)
  expect(await readOrder()).toBe('F0 · baseBody → face → frontHair')
  await hair.check()
  await face.uncheck()
  await draw(0)
  expect(await readOrder()).toBe('F0 · backHair → baseBody → frontHair')
  await face.check()

  await page.getByText('Front Hair 校正', { exact: true }).click()
  await expect(xSlider).toHaveValue('1.5')
  await expect(ySlider).toHaveValue('0.5')
  await expect(scaleSlider).toHaveValue('1.1')
  await xSlider.fill('12.5')
  await ySlider.fill('-7.5')
  await scaleSlider.fill('1.07')
  const adjustedFront = { xPx: 12.5, yPx: -7.5, scale: 1.07 }
  await page.getByRole('button', { name: '複製校正 JSON', exact: true }).click()
  await expect.poll(readClipboard).toBe(JSON.stringify(adjustedFront))
  const copyAll = page.getByRole('button', { name: '複製完整外觀校正 JSON', exact: true })
  const defaults = {
    'beginner-face-01': { xPx: 5.5, yPx: 27.5, scale: 1.3 },
    'beginner-back-hair-red-01': { xPx: -37.5, yPx: 6.5, scale: 1.18 },
    'beginner-front-hair-red-01': { xPx: 1.5, yPx: 0.5, scale: 1.1 },
  }
  const selection = { hairId: 'red-01', faceId: 'face-01' }
  const hairPicker = page.getByLabel('Hair', { exact: true })
  await copyAll.click()
  const readSelection = async () => JSON.parse(await readClipboard())
  await expect.poll(readSelection).toEqual({
    ...selection,
    calibrations: { ...defaults, 'beginner-front-hair-red-01': adjustedFront },
  })
  await hairPicker.selectOption('')
  await copyAll.click()
  await expect.poll(readSelection).toEqual({
    ...selection,
    hairId: null,
    calibrations: { 'beginner-face-01': defaults['beginner-face-01'] },
  })
  await hairPicker.selectOption('red-01')
  await page.getByText('Front Hair 校正', { exact: true }).click()
  await expect(xSlider).toHaveValue('12.5')
  await expect(ySlider).toHaveValue('-7.5')
  await expect(scaleSlider).toHaveValue('1.07')
  await page.getByRole('button', { name: '重置校正' }).click()
  await copyAll.click()
  await expect.poll(readSelection).toEqual({ ...selection, calibrations: defaults })
  await draw(0)
  await capture(page, testInfo, 'front-hair-01-desktop')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await draw(14)
  expect(await readOrder()).toBe(`F1 · ${completeOrder}`)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await draw(30)
  expect(await readOrder()).toBe(`F1 · ${completeOrder}`)
  await page.getByLabel('播放速度').selectOption('2')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await draw(3)
  expect(await readOrder()).toBe(`F2 · ${completeOrder}`)
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
})

test('uses real gameplay touch in landscape and samples the live WebGL render loop', async ({ browser, baseURL }, testInfo) => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 667, height: 375 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  })
  try {
    const page = await context.newPage()
    await installAtlasAudit(page, atlasDimensions)
    const hairRequests = []
    page.on('request', (request) => {
      if (/beginner-(?:back|front)-hair-red-01-atlas\./.test(request.url())) hairRequests.push(request.url())
    })
    await page.goto(previewUrl + '&appearanceDiagnostics=1')
    await expect(mapLabel(page)).toHaveText('Village')
    await previewButton(page).tap()
    await page.getByLabel('角色素材').selectOption('paper-doll')
    await expectCharacterTextures(page, undefined, 5)
    await previewButton(page).tap()
    const touch = await context.newCDPSession(page)
    const right = page.getByRole('button', { name: '向右', exact: true })
    const portal = page.getByRole('button', { name: '進入傳送門' })
    const portalHint = page.getByText('按 ↑／W 或點觸控 ↑ 進入傳送門')
    await right.scrollIntoViewIfNeeded()
    const { x, y, width, height } = await right.boundingBox()
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + width / 2, y: y + height / 2 }] })
    await expect.poll(() => portalHint.isVisible(), { intervals: [20] }).toBe(true)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    const portalBounds = await portal.boundingBox()
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: portalBounds.x + portalBounds.width / 2, y: portalBounds.y + portalBounds.height / 2 }],
    })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(mapLabel(page)).toHaveText('Forest Entrance')
    await expectCharacterTextures(page, undefined, 5)
    await expect(page.locator('.playground-canvas')).toHaveAttribute('data-parallax-textures', '4')
    await expect(hud(page)).toContainText('待機')
    expect((await appearance(page)).local).toMatchObject(completeAppearance)
    expect(new Set(hairRequests).size).toBe(2)
    expect(hairRequests).toHaveLength(2)
    const map = mapById.get('m1')
    const { position } = map.spawns.find(({ id }) => id === 'spawn_from_village')
    expect(await avatarPixels(page, map, position, [position], false, true)).toEqual([true])
    await capture(page, testInfo, 'front-hair-01-mobile')
    await previewButton(page).tap()
    await page.getByLabel('角色高度').selectOption('80')
    await page.getByLabel('腳底錨點').tap()
    await capture(page, testInfo, 'mobile-controls')
    await page.getByLabel('角色高度').selectOption('90')
    await page.getByLabel('腳底錨點').tap()
    await previewButton(page).tap()
    await page.getByRole('button', { name: '跳躍' }).tap()
    await expect(hud(page)).toContainText('跳躍')
    await expect(hud(page)).toContainText('待機')
    await recordLiveFps(page, browser, testInfo, 'mobile-d3d11')
    await page.getByRole('button', { name: '卸載場景' }).tap()
    await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
  } finally {
    await context.close()
  }
})

test('renders local and interpolated remote Paper Dolls in the same room using shared atlases per canvas', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const fixture = await startBrowserFixtureServer({ traceMovement: true })
  const peer = await browser.newPage({ baseURL })
  let peerSeat
  const paperDollRequests = []
  page.on('request', (request) => {
    if (/beginner-(?:base-body-idle|face-01|(?:back|front)-hair-red-01)-atlas\./.test(request.url())) paperDollRequests.push(request.url())
  })
  try {
    for (const client of [page, peer]) {
      await installAtlasAudit(client, atlasDimensions)
      await client.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) => {
        const seat = await fixture.reserve(route.request().postDataJSON())
        if (client === peer) peerSeat = seat
        await route.fulfill({ json: seat })
      })
      await client.goto(previewUrl + '&multiplayerDiagnostics=1&appearanceDiagnostics=1')
      await client.getByLabel('場景模式').selectOption('multiplayer')
      await expect(mapLabel(client)).toHaveText('Forest Entrance')
      await previewButton(client).click()
      await client.getByLabel('角色素材').selectOption('paper-doll')
      await expectCharacterTextures(client, undefined, 5)
      await previewButton(client).click()
    }
    await expect(page.getByLabel('同房角色數')).toHaveText('同房 2 人')
    const peerHost = peer.locator('.playground-canvas')
    const readX = () => peerHost.evaluate((element) => Number(element.dataset.localPredictedX))
    const startX = await readX()
    const authority = fixture.startMovementTrace(peerSeat, Date.now())
    await expect.poll(async () => (await appearance(page))?.remote[0]?.renderState).toBe('idle')
    const idle = { predicted: await appearance(peer), observer: await appearance(page) }
    await stage(peer).focus()
    await peer.keyboard.down('ArrowLeft')
    await expect.poll(async () => (await appearance(peer))?.local.renderState).toBe('run')
    await expect.poll(async () => (await appearance(page))?.remote[0]?.renderState).toBe('run')
    const run = { predicted: await appearance(peer), observer: await appearance(page) }
    await expect.poll(readX, { intervals: [50] }).toBeLessThan(startX - 60)
    await peer.keyboard.up('ArrowLeft')
    await expect(hud(peer)).toContainText('待機')
    await page.bringToFront()
    await expect.poll(async () => (await appearance(page))?.remote[0]?.renderState).toBe('idle')
    const released = { predicted: await appearance(peer), observer: await appearance(page) }
    const authoritative = authority
      .stop()
      .events.filter(({ kind }) => kind === 'tick')
      .map(({ serverTick, after }) => ({
        serverTick,
        action: after.action,
        locomotion: after.locomotion,
        moveX: after.moveX,
      }))
    for (const { predicted, observer } of [idle, run, released]) {
      expect(predicted.local).toMatchObject(completeAppearance)
      expect(observer.remote[0]).toMatchObject(completeAppearance)
    }
    expect(authoritative).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'none', locomotion: 'run' })]))
    expect(run.predicted.local.pose).toBe('neutral')
    expect(run.observer.remote[0].pose).toBe('neutral')
    const map = mapById.get('m1')
    const { position } = map.spawns.find(({ id }) => id === 'spawn_from_village')
    await expect
      .poll(async () => {
        const remote = await page.locator('.playground-canvas').evaluate((element) => JSON.parse(element.dataset.remoteFrame || 'null'))
        if (!remote || remote.x > position.x - 48) return []
        return avatarPixels(page, map, position, [position, remote], false, true)
      })
      .toEqual([true, true])
    await expectCharacterTextures(page, undefined, 5)
    expect(new Set(paperDollRequests).size).toBe(4)
    expect(paperDollRequests).toHaveLength(4)
    await previewButton(page).click()
    await page.getByLabel('Hair', { exact: true }).selectOption('')
    await page.getByLabel('Face', { exact: true }).selectOption('')
    await expect.poll(async () => (await appearance(page))?.local.order).toBe('baseBody')
    expect((await appearance(page)).remote[0]).toMatchObject(completeAppearance)
    expect((await appearance(peer)).local).toMatchObject(completeAppearance)
    const independent = { actor: await appearance(page), peer: await appearance(peer) }
    await capture(page, testInfo, 'separate-local-and-remote-appearance')
    await page.getByLabel('Hair', { exact: true }).selectOption('red-01')
    await page.getByLabel('Face', { exact: true }).selectOption('face-01')
    await expect.poll(async () => (await appearance(page))?.local.order).toBe(completeOrder)
    await previewButton(page).click()
    await writeFile(
      testInfo.outputPath('multiplayer-appearance.json'),
      JSON.stringify({ independent, idle, run, released, authoritative }, null, 2) + '\n'
    )
    await capture(page, testInfo, 'front-hair-01-multiplayer')
    await recordLiveFps(page, browser, testInfo, 'desktop-d3d11')
    await peer.getByRole('button', { name: '卸載場景' }).click()
    await expect.poll(() => readAtlasAudit(peer)).toEqual({ bitmaps: [], textures: [] })
    await page.bringToFront()
    await expect(page.getByLabel('同房角色數')).toHaveText('同房 1 人', { timeout: 40000 })
    await expectCharacterTextures(page, undefined, 5)
    expect(paperDollRequests).toHaveLength(4)
    await page.getByRole('button', { name: '卸載場景' }).click()
    await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
  } finally {
    await peer.close()
    await fixture.close()
  }
})
