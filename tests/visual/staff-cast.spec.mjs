import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { followCamera } from '../../apps/client/src/rendering/camera.ts'
import { startBrowserFixtureServer } from '../../apps/server/test/browser-fixture-server.mjs'
import staffManifest from '../../content/assets/experimental-staff-cast-01.json' with { type: 'json' }
import calibration from '../../content/assets/staff-cast-01-calibration.json' with { type: 'json' }
import { bodySize, createWalkthrough, mapById } from '../../packages/simulation/test/graybox-walkthrough.mjs'
import { installAtlasAudit, readAtlasAudit } from '../smoke/atlas-audit.mjs'
import { installFrameClock } from '../smoke/frame-clock.mjs'

test('Fire Impact begins on Forest Entrance F1 and survives recovery until expiry or transfer', async ({ page }, testInfo) => {
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, { '1536x256': 'fire-impact', '512x128': 'staff-flame' })
  const canvas = page.getByRole('img', { name: 'Beginner 平台場景' })
  const host = page.locator('.playground-canvas')
  const stage = page.getByRole('region', { name: '平台測試場' })
  const preview = page.getByText('角色預覽', { exact: true })
  const play = page.getByRole('button', { name: 'Play Staff Cast', exact: true })
  const facing = page.getByLabel('本機角色朝向')
  const requests = []
  page.on('request', (request) => {
    if (request.url().includes('fire-impact-01-atlas.')) requests.push(request.url())
  })
  await page.goto('/?character=1&parallax=1&appearanceDiagnostics=1')
  await expect(canvas).toBeVisible()
  await draw(12)
  await preview.click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  await page.getByRole('combobox', { name: '姿勢', exact: true }).selectOption('staff-cast')
  async function sample(ticks = 0) {
    await draw(ticks)
    return host.evaluate(({ dataset }) => ({
      pose: JSON.parse(dataset.appearance ?? 'null')?.staff?.index,
      impacts: JSON.parse(dataset.staffFireImpact ?? '[]'),
    }))
  }
  await expect.poll(async () => (await sample()).pose).toBe('idle')
  await expect.poll(() => readAtlasAudit(page)).toMatchObject({ bitmaps: expect.arrayContaining(['fire-impact', 'staff-flame']) })
  await page.getByLabel('Staff Frame').selectOption('1')
  expect(await sample(12)).toEqual({ pose: 1, impacts: [] })
  await preview.click()

  const plan = createWalkthrough()
  plan.approach('p_to_m1')
  plan.advance({ portalPressed: true })
  plan.walkTo(249)
  await stage.focus()
  let held = 0
  for (const { input } of plan.trace) {
    const move = input.moveX ?? 0
    if (move !== held) {
      if (held) await page.keyboard.up(held < 0 ? 'ArrowLeft' : 'ArrowRight')
      if (move) await page.keyboard.down(move < 0 ? 'ArrowLeft' : 'ArrowRight')
      held = move
    }
    if (input.portalPressed) await page.keyboard.press('ArrowUp')
    await draw(1)
  }
  if (held) await page.keyboard.up(held < 0 ? 'ArrowLeft' : 'ArrowRight')
  await expect(page.getByLabel('目前地圖')).toHaveText('Forest Entrance')
  await preview.click()
  await facing.selectOption('right')
  const impact = { targetId: 'spawn_slime_1', x: 465, y: 884, frame: 0, damage: '預覽 100' }
  await play.click()
  expect(await sample()).toEqual({ pose: 0, impacts: [] })
  await expect(play).toBeDisabled()
  expect(await sample(9)).toEqual({ pose: 0, impacts: [] })
  expect(await sample(1)).toEqual({ pose: 1, impacts: [impact] })
  await expect(play).toBeDisabled()
  await preview.click()
  await canvas.screenshot({ path: testInfo.outputPath('forest-fire-impact-f1.png') })
  expect(await sample(1)).toEqual({ pose: 1, impacts: [{ ...impact, frame: 1 }] })
  expect(await sample(9)).toEqual({ pose: 2, impacts: [{ ...impact, frame: 4 }] })
  await canvas.screenshot({ path: testInfo.outputPath('forest-fire-impact-f2.png') })
  expect(await sample(5)).toEqual({ pose: 2, impacts: [{ ...impact, frame: null }] })
  expect(await sample(9)).toEqual({ pose: 'idle', impacts: [] })

  await preview.click()
  await page.getByLabel('Staff Timing').selectOption('candidate')
  await facing.selectOption('left')
  await play.click()
  expect(await sample()).toEqual({ pose: 0, impacts: [] })
  expect(await sample(4)).toEqual({ pose: 1, impacts: [] })
  expect(await sample(3)).toEqual({ pose: 2, impacts: [] })
  await expect(play).toBeDisabled()
  expect(await sample(7)).toEqual({ pose: 'idle', impacts: [] })
  await expect(play).toBeEnabled()

  await facing.selectOption('right')
  await play.click()
  expect(await sample()).toEqual({ pose: 0, impacts: [] })
  expect(await sample(3)).toEqual({ pose: 0, impacts: [] })
  expect(await sample(4)).toEqual({ pose: 2, impacts: [impact] })
  await preview.click()
  await stage.focus()
  await page.keyboard.press('ArrowUp')
  expect((await sample(2)).impacts).toEqual([])
  await expect(page.getByLabel('目前地圖')).toHaveText('Village')
  expect(await sample(20)).toEqual({ pose: 'idle', impacts: [] })
  await preview.click()
  await expect(play).toBeEnabled()
  await preview.click()
  expect(requests).toHaveLength(1)
  expect((await readAtlasAudit(page)).textures.filter((atlas) => atlas === 'fire-impact')).toHaveLength(1)
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect(canvas).toHaveCount(0)
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
  await page.getByRole('button', { name: '載入場景', exact: true }).click()
  await expect(canvas).toBeVisible()
  await expect.poll(async () => (await sample()).pose).toBe('idle')
  expect(await sample(20)).toEqual({ pose: 'idle', impacts: [] })
})

test('Fire Impact preview is isolated and L requests real Fire Burst damage', async ({ page }) => {
  const fixture = await startBrowserFixtureServer({ combatScenario: true, extraAttackTarget: true })
  await installAtlasAudit(page, { '1536x256': 'fire-impact' })
  const host = page.locator('.playground-canvas')
  const canvas = page.getByRole('img', { name: 'Beginner 平台場景' })
  const hp = () =>
    host.evaluate(({ dataset }) =>
      JSON.parse(dataset.sharedMonsters ?? '[]')
        .map(({ monsterId, hp }) => [monsterId, hp])
        .sort(([a], [b]) => a.localeCompare(b))
    )
  try {
    await page.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) => {
      await route.fulfill({ json: await fixture.reserve(route.request().postDataJSON()) })
    })
    await page.goto('/?character=1&appearanceDiagnostics=1&multiplayerDiagnostics=1')
    await page.getByLabel('場景模式').selectOption('multiplayer')
    await expect(page.getByLabel('目前地圖')).toHaveText('Forest Entrance', { timeout: 15000 })
    await page.getByText('角色預覽', { exact: true }).click()
    await page.getByLabel('角色素材').selectOption('paper-doll')
    await page.getByRole('combobox', { name: '姿勢', exact: true }).selectOption('staff-cast')
    await page.getByLabel('本機角色朝向').selectOption('right')
    await expect(host).toHaveAttribute('data-staff-diagnostics', /Idle 持杖/)
    await expect.poll(() => readAtlasAudit(page)).toMatchObject({ bitmaps: expect.arrayContaining(['fire-impact']) })
    await expect.poll(async () => (await hp()).length).toBeGreaterThanOrEqual(2)
    const mana = page.getByLabel('目前 MP')
    await expect(mana).toHaveText('MP 30 / 30')
    const before = await hp()
    await host.evaluate((element) => {
      const observer = new globalThis.MutationObserver(() => {
        const impacts = JSON.parse(element.dataset.staffFireImpact ?? '[]')
        if (impacts.filter(({ frame }) => frame !== null).length !== 2) return
        observer.disconnect()
        globalThis.sampledStaffImpacts = impacts
      })
      observer.observe(element, { attributeFilter: ['data-staff-fire-impact'] })
    })
    await page.getByRole('button', { name: 'Play Staff Cast', exact: true }).click()
    await expect.poll(() => page.evaluate(() => globalThis.sampledStaffImpacts)).toHaveLength(2)
    const impacts = await page.evaluate(() => globalThis.sampledStaffImpacts)
    expect(new Set(impacts.map(({ targetId }) => targetId)).size).toBe(2)
    expect(impacts.map(({ damage }) => damage)).toEqual(['預覽 100', '預覽 100'])
    expect(await hp()).toEqual(before)
    expect(fixture.attackPreviewEvents()).toEqual([])
    await expect(host).toHaveAttribute('data-combat-damage-seen', '0')
    await expect(mana).toHaveText('MP 30 / 30')
    await expect(host).not.toHaveAttribute('data-staff-fire-impact')

    await host.evaluate((element) => {
      const observer = new globalThis.MutationObserver(() => {
        const { local } = JSON.parse(element.dataset.combatCasts ?? '{}')
        if (!local || !local.flame) return
        observer.disconnect()
        globalThis.sampledGameplayCast = local
      })
      observer.observe(element, { attributeFilter: ['data-combat-casts'] })
    })
    const stage = page.getByRole('region', { name: '平台測試場' })
    await stage.focus()
    await page.keyboard.press('KeyL')
    await expect(mana).toHaveText('MP 29 / 30')
    await expect
      .poll(() => page.evaluate(() => globalThis.sampledGameplayCast))
      .toMatchObject({ slot: 'weaponBack', lengthWorldUnits: 100 })
    await expect(host).toHaveAttribute('data-combat-damage-seen', '2')
    const hits = fixture.attackPreviewEvents()
    expect(hits).toHaveLength(2)
    expect(
      hits.every(
        ({ kind, attackKind, tick, generation }) =>
          kind === 'monster' && attackKind === 'fire-burst' && tick === hits[0].tick && generation === 1
      )
    ).toBe(true)
    const beforeById = new Map(before)
    const afterById = new Map(await hp())
    for (const hit of hits) expect(afterById.get(hit.targetId)).toBe(beforeById.get(hit.targetId) - hit.amount)
    await expect(host).not.toHaveAttribute('data-staff-fire-impact')
    await page.keyboard.press('Digit2')
    await expect(mana).toHaveText('MP 30 / 30')

    await page.getByRole('button', { name: '卸載場景' }).click()
    await expect(canvas).toHaveCount(0)
    await expect(host).not.toHaveAttribute('data-staff-fire-impact')
  } finally {
    await fixture.close()
  }
})

test('Fire Burst accepts a landscape touch request', async ({ browser, baseURL }) => {
  const fixture = await startBrowserFixtureServer({ combatScenario: true, extraAttackTarget: true })
  const mobile = await browser.newPage({ baseURL, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })
  try {
    let seat
    await mobile.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) => {
      seat = await fixture.reserve(route.request().postDataJSON())
      await route.fulfill({ json: seat })
    })
    await mobile.goto('/?multiplayerDiagnostics=1')
    await mobile.getByLabel('場景模式').selectOption('multiplayer')
    await expect(mobile.getByLabel('目前 MP')).toHaveText('MP 30 / 30')
    await expect.poll(() => fixture.ownerAck(seat)).toBeGreaterThan(0)
    await mobile.getByRole('button', { name: 'Fire Burst', exact: true }).tap()
    await expect(mobile.getByLabel('目前 MP')).toHaveText('MP 29 / 30')
    await expect(mobile.locator('.playground-canvas')).toHaveAttribute('data-combat-damage-seen', '2')
  } finally {
    await mobile.close()
    await fixture.close()
  }
})

test('Staff Cast renders and calibrates three poses with the same texture in both facings', async ({ page, context }, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const draw = await installFrameClock(page)
  await installAtlasAudit(page, Object.fromEntries(staffManifest.atlases.map(({ width, height, id }) => [`${width}x${height}`, id])))
  const canvas = page.getByRole('img', { name: 'Beginner 平台場景' })
  const host = page.locator('.playground-canvas')
  const readout = page.getByText('角色預覽', { exact: true })
  const pose = page.getByRole('combobox', { name: '姿勢', exact: true })
  const frame = page.getByLabel('Staff Frame')
  const facing = page.getByLabel('本機角色朝向')
  const showStaff = page.getByLabel('Show staff')
  const showAnchors = page.getByLabel('Show anchors')
  const body = page.getByLabel('Staff Body')
  const clothedIdle = 'frontHair → weaponBack → nearArm'
  const castOrder = 'backHair → head → farArm → farLeg → nearLeg → torso → face → frontHair → weaponBack → nearArm'
  const atlasRequests = []
  const errors = []
  page.on('request', (request) => {
    if (/(?:beginner-staff-cast-01|thorn-staff-01)-atlas/.test(request.url())) atlasRequests.push(request.url())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/?character=1&appearanceDiagnostics=1')
  await expect(canvas).toBeVisible({ timeout: 15000 })
  await draw(20)
  await readout.click()
  await page.getByLabel('角色素材').selectOption('paper-doll')
  await pose.selectOption('staff-cast')
  const current = async () => {
    await draw(0)
    const sample = await host.evaluate((element) => JSON.parse(element.dataset.appearance ?? 'null'))
    return { ...sample.staff, order: sample.local.order, frameIndex: sample.local.frameIndex }
  }
  const edit = async (label, value) => {
    const input = page.getByLabel(label, { exact: true })
    await input.fill(String(value))
    await input.press('Enter')
  }
  await expect.poll(async () => (await current()).order).toContain(clothedIdle)
  await page.getByLabel('Clothing', { exact: true }).selectOption('hoodie-01')
  await expect.poll(async () => (await current()).order).toContain('nearSleeve')
  const bounds = await canvas.boundingBox()
  const setup = await current()
  expect(setup.index).toBe('idle')
  expect(setup.order.endsWith(clothedIdle)).toBe(true)
  const camera = followCamera({ x: setup.foot.x, y: setup.foot.y - bodySize.height / 2 }, mapById.get('village').bounds, bounds)
  const screen = (point) => ({
    x: (point.x - camera.origin.x) * camera.scale,
    y: (point.y - camera.origin.y) * camera.scale,
  })
  const footScreen = screen(setup.foot)
  const crop = {
    x: Math.max(0, Math.floor(bounds.x + footScreen.x - 115)),
    y: Math.max(0, Math.floor(bounds.y + footScreen.y - 110)),
    width: 230,
    height: 165,
  }
  const diagnostics = {}
  const idle = {}
  for (const direction of ['left', 'right']) {
    await facing.selectOption(direction)
    await frame.selectOption('idle')
    idle[direction] = await current()
    expect(idle[direction]).toMatchObject({ index: 'idle', textureUid: setup.textureUid, mainHand: calibration.frames[2].mainHand })
    expect(idle[direction].order.endsWith(clothedIdle)).toBe(true)
    await readout.click()
    await page.screenshot({ clip: crop, scale: 'css', path: testInfo.outputPath(`staff-${direction}-idle.png`) })
    await readout.click()
    diagnostics[direction] = []
    for (let index = 0; index < 3; index++) {
      await frame.selectOption(String(index))
      const model = await current()
      diagnostics[direction].push(model)
      expect(model).toMatchObject(calibration.frames[index])
      expect(model.lengthWorldUnits).toBe(100)
      expect(model.textureUid).toBe(setup.textureUid)
      expect(Math.hypot(model.axisEnd.x - model.bottom.x, model.axisEnd.y - model.bottom.y)).toBeCloseTo(100, 8)
      expect(model.order).toBe(castOrder)
      const mirror = direction === 'left' ? 1 : -1
      const { x, y, rotationDeg } = model.mainHand
      expect(model.grip.x).toBeCloseTo(model.foot.x + mirror * (x - 192) * 0.3125, 8)
      expect(model.grip.y).toBeCloseTo(model.foot.y + (y - 320) * 0.3125, 8)
      const angle = (rotationDeg * Math.PI) / 180
      const dx = (calibration.castOriginPx.x - calibration.gripPx.x) * 0.3125
      const dy = (calibration.castOriginPx.y - calibration.gripPx.y) * 0.3125
      expect(model.castOrigin.x).toBeCloseTo(model.grip.x + mirror * (dx * Math.cos(angle) - dy * Math.sin(angle)), 8)
      expect(model.castOrigin.y).toBeCloseTo(model.grip.y + dx * Math.sin(angle) + dy * Math.cos(angle), 8)
      await expect(host).toHaveAttribute('data-staff-diagnostics', new RegExp(`F${index} .*100 WU`))
      await readout.click()
      await page.screenshot({ clip: crop, scale: 'css', path: testInfo.outputPath(`staff-${direction}-f${index}.png`) })
      await readout.click()
    }
    const { grip, castOrigin, bottom, axisEnd, groundPenetration } = diagnostics[direction][2]
    expect(idle[direction]).toMatchObject({ grip, castOrigin, bottom, axisEnd, groundPenetration })
  }
  for (const [index, left] of diagnostics.left.entries()) {
    const right = diagnostics.right[index]
    for (const anchor of ['grip', 'castOrigin', 'bottom', 'axisEnd']) {
      expect(left[anchor].x + right[anchor].x).toBeCloseTo(2 * setup.foot.x, 8)
      expect(left[anchor].y).toBeCloseTo(right[anchor].y, 8)
    }
  }

  await facing.selectOption('left')
  await frame.selectOption('1')
  await edit('Staff Length WU', 150)
  await showAnchors.uncheck()
  await current()
  await expect(host).not.toHaveAttribute('data-staff-diagnostics')
  await readout.click()
  const staffVisible = await canvas.screenshot()
  await readout.click()
  await showStaff.uncheck()
  expect((await current()).order).not.toContain('weaponBack')
  await readout.click()
  const staffHidden = await canvas.screenshot()
  const boundaryX = screen({ x: setup.foot.x - 192 * 0.3125, y: setup.foot.y }).x
  const beyondBodyCanvas = await page.evaluate(
    async ({ visible, hidden, boundaryX }) => {
      async function data(encoded) {
        const bitmap = await globalThis.createImageBitmap(await (await globalThis.fetch('data:image/png;base64,' + encoded)).blob())
        const ctx = new globalThis.OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
        ctx.drawImage(bitmap, 0, 0)
        const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
        bitmap.close()
        return image
      }
      const [a, b] = await Promise.all([data(visible), data(hidden)])
      let changed = 0
      for (let y = 0; y < a.height; y++) {
        for (let x = 0; x < Math.floor(boundaryX) - 1; x++) {
          const i = (y * a.width + x) * 4
          if (Math.max(...[0, 1, 2].map((channel) => Math.abs(a.data[i + channel] - b.data[i + channel]))) > 3) changed++
        }
      }
      return changed
    },
    { visible: staffVisible.toString('base64'), hidden: staffHidden.toString('base64'), boundaryX }
  )
  expect(beyondBodyCanvas).toBeGreaterThan(5)

  await readout.click()
  await showStaff.check()
  await showAnchors.check()
  await frame.selectOption('0')
  await edit('Staff Length WU', 125)
  await edit('Grip X', 190)
  await edit('Cast Origin Y', 37)
  await edit('Hand X', 270)
  await edit('Hand Y', 300)
  await edit('Rotation °', -90)
  const changed = await current()
  expect(changed).toMatchObject({ lengthWorldUnits: 125, mainHand: { x: 270, y: 300, rotationDeg: -90 }, slot: 'weaponBack' })
  expect(changed.groundPenetration).toBeGreaterThan(0)
  await expect(host).toHaveAttribute('data-staff-diagnostics', /長杖低於腳底基準/)
  for (const index of [1, 2]) {
    await frame.selectOption(String(index))
    const model = await current()
    expect(model.mainHand).toEqual(calibration.frames[index].mainHand)
    expect(Math.hypot(model.bottom.x - model.axisEnd.x, model.bottom.y - model.axisEnd.y)).toBeCloseTo(125, 8)
  }
  await page.getByRole('button', { name: '複製 Staff 校正 JSON' }).click()
  const exported = await page.evaluate(async () => JSON.parse(await globalThis.navigator.clipboard.readText()))
  expect(exported).toEqual({
    ...calibration,
    lengthWorldUnits: 125,
    gripPx: { ...calibration.gripPx, x: 190 },
    castOriginPx: { ...calibration.castOriginPx, y: 37 },
    frames: [{ index: 0, mainHand: { x: 270, y: 300, rotationDeg: -90 }, slot: 'weaponBack' }, ...calibration.frames.slice(1)],
  })
  await edit('Hand X', 160)
  const editedRecovery = await current()
  expect(editedRecovery.mainHand.x).toBe(160)
  await frame.selectOption('idle')
  expect(await current()).toMatchObject({
    index: 'idle',
    mainHand: editedRecovery.mainHand,
    grip: editedRecovery.grip,
    castOrigin: editedRecovery.castOrigin,
  })
  await page.getByRole('button', { name: '重置校正' }).click()
  await frame.selectOption('1')
  await body.selectOption('png')
  expect((await current()).order).toBe('baseBody')
  await body.selectOption('pxo')

  const playing = page.getByRole('button', { name: 'Play Staff Cast', exact: true })
  await playing.click()
  expect((await current()).index).toBe(0)
  await draw(11)
  expect((await current()).index).toBe(1)
  await draw(10)
  expect((await current()).index).toBe(2)
  await draw(10)
  const afterCast = await current()
  expect(afterCast).toMatchObject({ index: 'idle', textureUid: setup.textureUid, mainHand: setup.mainHand })
  expect(afterCast.order).toBe(setup.order)
  await page.getByLabel('Staff Timing').selectOption('candidate')
  await playing.click()
  expect((await current()).index).toBe(0)
  await draw(5)
  expect((await current()).index).toBe(1)
  await draw(3)
  expect((await current()).index).toBe(2)
  await draw(7)
  expect((await current()).index).toBe('idle')
  await draw(45)
  const breathing = await current()
  expect(breathing.index).toBe('idle')
  expect(breathing.frameIndex).not.toBe(afterCast.frameIndex)
  expect(breathing.mainHand).toEqual(afterCast.mainHand)
  expect(breathing.grip).toEqual(afterCast.grip)
  for (let i = 0; i < 15; i++) {
    await playing.click()
    expect((await current()).index).toBe(0)
    await draw(16)
    expect((await current()).index).toBe('idle')
  }
  expect((await current()).textureUid).toBe(setup.textureUid)
  expect(atlasRequests).toHaveLength(2)
  const assets = await readAtlasAudit(page)
  for (const { id } of staffManifest.atlases) {
    expect(assets.bitmaps.filter((atlas) => atlas === id)).toHaveLength(1)
    // Village has no targets, so Fire Impact is decoded but has never been drawn.
    expect(assets.textures.filter((atlas) => atlas === id)).toHaveLength(id === 'fire-impact-01-atlas' ? 0 : 1)
  }

  await pose.selectOption('idle')
  await page.getByLabel('動畫幀').selectOption('0')
  await page.getByLabel('Weapon', { exact: true }).selectOption('training-sword-01')
  await expect.poll(async () => (await current()).order).toContain('upperClothing → weaponBack → nearArm → nearSleeve')
  await expect(host).not.toHaveAttribute('data-staff-diagnostics')
  await readout.click()
  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect(canvas).toHaveCount(0)
  await expect.poll(() => readAtlasAudit(page)).toEqual({ bitmaps: [], textures: [] })
  expect(errors).toEqual([])
  await writeFile(
    testInfo.outputPath('staff-diagnostics.json'),
    JSON.stringify({ diagnostics, idle, beyondBodyCanvas, atlasRequests, assets }, null, 2)
  )
})

test('Staff Cast controls respond to touch in landscape', async ({ browser, baseURL }) => {
  const mobile = await browser.newPage({ baseURL, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })
  try {
    await mobile.goto('/?character=1')
    await expect(mobile.getByRole('img', { name: 'Beginner 平台場景' })).toBeVisible({ timeout: 15000 })
    await mobile.getByText('角色預覽', { exact: true }).tap()
    await mobile.getByLabel('角色素材').selectOption('paper-doll')
    await mobile.getByRole('combobox', { name: '姿勢', exact: true }).selectOption('staff-cast')
    const host = mobile.locator('.playground-canvas')
    await expect(host).toHaveAttribute('data-staff-diagnostics', /^Idle 持杖 · 100 WU/, { timeout: 15000 })
    await mobile.getByLabel('本機角色朝向').selectOption('right')
    await mobile.getByLabel('Staff Frame').selectOption('2')
    await expect(host).toHaveAttribute('data-staff-diagnostics', /^F2 Recovery · 100 WU/, { timeout: 15000 })
    await mobile.getByLabel('Show anchors').tap()
    await expect(host).not.toHaveAttribute('data-staff-diagnostics')
    await mobile.getByLabel('Show anchors').tap()
    await expect(host).toHaveAttribute('data-staff-diagnostics', /^F2 Recovery/)
    await mobile.getByRole('button', { name: 'Play Staff Cast', exact: true }).tap()
    await expect(host).toHaveAttribute('data-staff-diagnostics', /^Idle 持杖/)
  } finally {
    await mobile.close()
  }
})
