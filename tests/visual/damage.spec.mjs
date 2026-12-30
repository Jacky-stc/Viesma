import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import process from 'node:process'
import { startBrowserFixtureServer } from '../../apps/server/test/browser-fixture-server.mjs'
import { bodySize, mapById } from '../../packages/simulation/test/graybox-walkthrough.mjs'
test.use({ video: process.env.FEEDBACK_VIDEO === '1' ? { mode: 'on', size: { width: 1280, height: 720 } } : 'off' })
test('confirmed Forest Entrance Fire Burst', async ({ page }, info) => {
  const fixture = await startBrowserFixtureServer({ combatScenario: true, extraAttackTarget: true })
  try {
    await page.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) =>
      route.fulfill({ json: await fixture.reserve(route.request().postDataJSON()) })
    )
    await page.route('**/api/auth/session', (route) => route.fulfill({ status: 401 }))
    await page.goto('/?multiplayerDiagnostics=1&parallax=1')
    await page.getByLabel('場景模式').selectOption('multiplayer')
    await expect(page.getByLabel('目前地圖')).toHaveText('Forest Entrance', { timeout: 15000 })
    const host = page.locator('.playground-canvas')
    await expect(host).toHaveAttribute('data-parallax-textures', '4')
    await page.getByRole('region', { name: '平台測試場' }).focus()
    await page.keyboard.press('KeyL')
    await page.waitForFunction(() => globalThis.document.querySelector('.playground-canvas').dataset.combatDamageLabels)
    await page.screenshot({ path: info.outputPath('forest.png') })
    const hits = fixture.attackPreviewEvents()
    expect(hits).toHaveLength(2)
    expect(hits.every((h) => !!h.attackerId)).toBe(true)
    await expect(host).toHaveAttribute('data-combat-damage-labels', '')
  } finally {
    await fixture.close()
  }
})

test('Crystal Cavern feedback, pool and frame intervals', async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.route('**/parallax.html*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"><main style="height:100vh"></main>' })
  )
  await page.goto('/parallax.html?feedback=1')
  await page.evaluate(
    async ({ map, body }) => {
      const entry = '/src/rendering/world-renderer.ts'
      const { createWorldRenderer } = await import(entry)
      const host = globalThis.document.querySelector('main')
      const controller = new globalThis.AbortController()
      const renderer = await createWorldRenderer(host, body, controller.signal)
      const frame = { map, position: { x: 2050, y: 1152 - body.height }, state: 'idle', facing: 'right', visualTick: 0 }
      globalThis.scene = { renderer, frame, controller, host }
      function draw(now) {
        if (controller.signal.aborted) return
        frame.visualTick = now * 0.03
        renderer.render(frame)
        globalThis.requestAnimationFrame(draw)
      }
      draw(0)
    },
    { body: bodySize, map: mapById.get('m4') }
  )
  await expect(page.locator('main')).toHaveAttribute('data-parallax-textures', '12')
  const click = (title) =>
    page.evaluate((title) => [...globalThis.document.querySelectorAll('button')].find((b) => b.textContent === title).click(), title)
  const field = (name, v) =>
    page.evaluate(
      ([name, value]) => {
        const input = globalThis.document.querySelector('input[aria-label="' + name + '"]')
        input.value = String(value)
        input.dispatchEvent(new globalThis.Event('input'))
      },
      [name, v]
    )
  async function capture(title, name, delay = 140) {
    await click(title)
    await page.waitForTimeout(delay)
    await page.screenshot({ path: info.outputPath(name + '.png') })
  }
  for (const title of ['Normal', 'Critical', 'Received', 'Heal', 'MISS']) {
    await capture(title, title.toLowerCase())
    await page.waitForTimeout(660)
  }
  await field('Interval ms', 0)
  for (const n of [2, 3, 5, 8, 12, 20]) {
    await field('Multi-hit count', n)
    await capture('Multi-hit', 'stack-' + n)
  }
  await field('Multi-hit count', 5)
  await field('Glyph spacing', 1)
  await field('Stack spacing Y', 36)
  await capture('Multi-hit', 'loose')
  await click('Reset defaults')
  await expect(page.locator('[aria-label="Stack spacing Y"]')).toHaveValue('18.9999999999999')
  await field('Interval ms', 50)
  await capture('Mixed', 'mixed', 340)
  await capture('Multiple targets', 'targets', 350)
  const download = page.waitForEvent('download')
  await click('Export JSON')
  const path = await (await download).path()
  await click('Reset defaults')
  await page.locator('input[type=file]').setInputFiles(path)
  await expect(page.locator('details output')).toHaveText('Imported')
  await expect(page.locator('[aria-label="Interval ms"]')).toHaveValue('50')
  await click('Reset defaults')
  const results = await page.evaluate(async () => {
    const { host, renderer, controller, frame } = globalThis.scene
    const stats = () => JSON.parse(host.dataset.feedback)
    const next = () => new Promise((resolve) => globalThis.requestAnimationFrame(resolve))
    const list = []
    const lifetime = [...globalThis.document.querySelectorAll('label')].find((el) => el.textContent === 'lifetime').querySelector('input')
    lifetime.value = '60000'
    lifetime.oninput()
    for (const count of [0, 100, 300, 500]) {
      renderer.resetRoom()
      if (count) [...globalThis.document.querySelectorAll('button')].find((b) => b.textContent === 'Stress ' + count).click()
      for (let i = 0; i < 5; i++) await next()
      const samples = []
      let time = await next()
      for (let i = 0; i < 45; i++) {
        const t = await next()
        samples.push(t - time)
        time = t
      }
      const before = stats()
      renderer.resetRoom()
      await next()
      list.push({
        count,
        before,
        after: stats(),
        mean: samples.reduce((a, b) => a + b) / samples.length,
        p95: samples.sort((a, b) => a - b)[42],
      })
    }
    frame.position.x = 0
    await next()
    controller.abort()
    return { list, disposed: !host.querySelector('canvas') && !host.dataset.feedback }
  })
  await writeFile(info.outputPath('metrics.json'), JSON.stringify(results, null, 2))
  for (const item of results.list) {
    expect(item.before.active).toBe(item.count)
    expect(item.after.active).toBe(0)
    expect(item.after.freeGroups).toBeGreaterThanOrEqual(item.count)
  }
  expect(results.disposed).toBe(true)
})
