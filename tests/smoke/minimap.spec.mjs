import { expect, test } from '@playwright/test'
import { startBrowserFixtureServer } from '../../apps/server/test/browser-fixture-server.mjs'
import { initialPhysicsBalance, loadGrayboxGameData } from '../../packages/game-data/dist/index.js'
import { routeFixtureRoom, routeFixtureTravel } from './fixture-room-routes.mjs'
import { installFrameClock } from './frame-clock.mjs'

const { tiledMaps } = loadGrayboxGameData()

function minimap(page) {
  const panel = page.locator('.playground-minimap')
  return { panel, title: panel.locator('summary'), svg: panel.locator('svg'), player: panel.locator('svg g') }
}

async function expectMap(page, id, name) {
  const map = tiledMaps.find((map) => map.id === id)
  const { origin, width, height } = map.bounds
  const { title, svg, player } = minimap(page)
  await expect(title).toHaveText(name)
  await expect(svg).toHaveAttribute('viewBox', `${origin.x} ${origin.y} ${width} ${height}`)
  await expect(svg.locator('.minimap-solid, .minimap-oneWay')).toHaveCount(map.colliders.length)
  await expect(svg.locator('.minimap-npc')).toHaveCount(map.npcs.length)
  await expect(svg.locator('.minimap-portal')).toHaveCount(map.portals.length)
  await expect(player).toHaveAttribute('transform', /^translate\(/)
}

test('desktop minimap follows presentation without capturing the scene and clears on unload', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  const draw = await installFrameClock(page)
  await page.goto('/')
  const canvas = page.getByRole('img', { name: 'Beginner 平台場景' })
  await expect(canvas).toBeVisible()
  await draw(0)
  await expectMap(page, 'village', 'Village')
  const { panel, title, svg, player } = minimap(page)
  const village = tiledMaps.find(({ id }) => id === 'village')
  const { position } = village.spawns.find(({ id }) => id === 'spawn_respawn')
  await expect(player).toHaveAttribute(
    'transform',
    `translate(${position.x + initialPhysicsBalance.bodyWidthWorldUnits / 2} ${position.y + initialPhysicsBalance.bodyHeightWorldUnits})`
  )

  const checkTransform = () =>
    svg.evaluate((element) => {
      const { x, y, width, height } = element.viewBox.baseVal
      const matrix = element.getScreenCTM()
      const topLeft = new globalThis.DOMPoint(x, y).matrixTransform(matrix)
      const bottomRight = new globalThis.DOMPoint(x + width, y + height).matrixTransform(matrix)
      const box = element.getBoundingClientRect()
      return {
        scale: matrix.a,
        aspect: (bottomRight.x - topLeft.x) / (bottomRight.y - topLeft.y),
        ratio: width / height,
        centered:
          Math.abs((topLeft.x + bottomRight.x) / 2 - box.left - box.width / 2) < 0.1 &&
          Math.abs((topLeft.y + bottomRight.y) / 2 - box.top - box.height / 2) < 0.1,
        hitsCanvas: globalThis.document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.tagName === 'CANVAS',
      }
    })
  const desktop = await checkTransform()
  expect(desktop.aspect).toBeCloseTo(desktop.ratio)
  expect(desktop).toMatchObject({ centered: true, hitsCanvas: true })
  const geometry = await svg.locator('.minimap-solid').first().elementHandle()
  const start = await player.getAttribute('transform')
  const box = await svg.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.getByLabel('平台測試場')).toBeFocused()
  await page.keyboard.down('ArrowRight')
  await draw(30)
  await page.keyboard.up('ArrowRight')
  await expect(player).not.toHaveAttribute('transform', start)
  expect(await geometry.evaluate((element) => element.isConnected)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('desktop.png') })

  await title.focus()
  await page.keyboard.press('Enter')
  await expect(svg).toBeHidden()
  await expect(title).toBeFocused()
  await page.keyboard.press('Space')
  await expect(svg).toBeVisible()
  await expect(title).toBeFocused()
  await page.setViewportSize({ width: 667, height: 375 })
  const compact = await checkTransform()
  expect(compact.scale).toBeLessThan(desktop.scale)
  expect(compact.aspect).toBeCloseTo(compact.ratio)
  expect(compact).toMatchObject({ centered: true, hitsCanvas: true })

  await page.getByRole('button', { name: '卸載場景' }).click()
  await expect(panel).toBeHidden()
  await expect(svg.locator('line')).toHaveCount(0)
  await draw(12)
  await expect(svg.locator('line')).toHaveCount(0)
})

test.describe('landscape touch', () => {
  test.use({ viewport: { width: 667, height: 375 }, hasTouch: true, isMobile: true })

  test('landscape minimap survives a live transfer and reconnect alongside touch controls', async ({ page }, testInfo) => {
    const fixture = await startBrowserFixtureServer({ soloLoopScenario: true, groundLootScenario: true })
    try {
      const initialSeat = await routeFixtureRoom(page, fixture)
      const destinationSeat = await routeFixtureTravel(page, fixture)
      await page.goto('/?multiplayerDiagnostics=1')
      await page.getByLabel('場景模式').selectOption('multiplayer')
      await expectMap(page, 'm1', 'Forest Entrance')
      const { panel, title, svg } = minimap(page)
      const touch = page.getByRole('group', { name: '觸控操作' })
      await expect(touch).toBeVisible()
      expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBe(667)
      await page.getByLabel('平台測試場').scrollIntoViewIfNeeded()
      const panelBox = await panel.boundingBox()
      const controlsBox = await touch.boundingBox()
      expect(panelBox.y + panelBox.height).toBeLessThan(controlsBox.y)
      expect(panelBox.y).toBeGreaterThanOrEqual(0)
      expect(controlsBox.y + controlsBox.height).toBeLessThanOrEqual(375)
      await page.screenshot({ path: testInfo.outputPath('landscape.png') })

      await title.tap()
      await expect(svg).toBeHidden()
      await title.tap()
      await expect(svg).toBeVisible()
      const originPlatform = await svg.locator('line').first().elementHandle()
      fixture.placeAtLootFixturePortal(initialSeat(), 'p_to_village')
      await expect.poll(() => fixture.movementAt(initialSeat()).eligiblePortal).toBe('p_to_village')
      const stage = page.locator('.playground-canvas')
      await expect(stage).toHaveAttribute('data-local-predicted-x', String(fixture.movementAt(initialSeat()).x))
      await page.getByRole('button', { name: '進入傳送門' }).tap()
      await expectMap(page, 'village', 'Village')
      expect(await originPlatform.evaluate((element) => element.isConnected)).toBe(false)

      expect(fixture.drop(destinationSeat())).toBe(true)
      await expect(stage).toHaveAttribute('data-multiplayer-scene-revision', '3')
      await expectMap(page, 'village', 'Village')
      await expect(touch).toBeVisible()
    } finally {
      await page.close()
      await fixture.close()
    }
  })
})
