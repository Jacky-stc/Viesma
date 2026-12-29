import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createConnection, createServer } from 'node:net'
import process from 'node:process'
import { loadGrayboxGameData } from '../../packages/game-data/dist/index.js'
import { createPostgresDatabase, readPostgresConfig } from '../../packages/persistence/dist/index.js'

async function post(page, origin, operation, data) {
  const { csrfToken } = await (await page.request.get('/api/auth/csrf')).json()
  return page.request.post('/api/auth/' + operation, { headers: { Origin: origin, 'X-CSRF-Token': csrfToken }, data })
}

test.use({ deviceScaleFactor: 1 })

test('production HUD follows confirmed economy, travel and reconnect and clears on reselection', async ({ page, baseURL }, info) => {
  test.setTimeout(60_000)
  const touch = info.project.name !== 'desktop'
  if (touch) await page.setViewportSize({ width: 667, height: 375 })
  await page.clock.install()
  const activate = (button) => (touch ? button.tap() : button.click())
  const hud = page.getByLabel('Beginner 狀態')
  const stage = page.getByLabel('平台測試場')
  const map = page.getByLabel('目前地圖')
  const gold = hud.locator('.gameplay-gold')
  const hpPotions = hud.getByLabel('HP 藥水數量')
  const mpPotions = hud.getByLabel('MP 藥水數量')
  const consume = hud.getByRole('status', { name: '藥水使用結果' })
  const db = createPostgresDatabase(readPostgresConfig(process.env))
  const suffix = randomUUID().slice(0, 6)
  const primary = '旅人' + suffix
  const secondary = '旅伴' + suffix
  let socket
  let server
  let connections = 0
  let initialInventory
  let holdPurchase = false
  let heldPurchase
  let holdInventory = false
  let heldInventory
  let beforeMatchmaking
  const peers = new Set()
  const cutSockets = () => {
    for (const disconnect of peers) disconnect()
  }
  // Drop the TCP stream without sending a WebSocket close handshake. The same
  // authenticated matchmaking HTTP requests still go through the normal preview.
  const proxy = createServer((client) => {
    const upstream = createConnection(Number(process.env.VIESMA_SERVER_PORT), '127.0.0.1')
    const disconnect = () => {
      peers.delete(disconnect)
      client.destroy()
      upstream.destroy()
    }
    peers.add(disconnect)
    client.on('error', disconnect).on('close', disconnect)
    upstream.on('error', disconnect).on('close', disconnect)
    client.pipe(upstream).pipe(client)
  }).listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  const address = '127.0.0.1:' + proxy.address().port
  const choose = (name) => activate(page.getByRole('button', { name: '選擇 ' + name }))

  await page.route('**/multiplayer/matchmake/**', async (route) => {
    if (beforeMatchmaking && route.request().url().includes('/joinById/')) {
      if (!(await beforeMatchmaking())) return route.abort()
    }
    const response = await route.fetch()
    if (!response.ok()) return route.fulfill({ response })
    await route.fulfill({ response, json: { ...(await response.json()), publicAddress: address } })
  })
  await page.routeWebSocket(
    ({ host }) => host === address,
    (client) => {
      socket = client
      const upstream = client.connectToServer()
      server = upstream
      connections++
      client.onMessage((message) => {
        if (holdPurchase && typeof message !== 'string' && message.includes('PurchaseItem')) {
          heldPurchase = message
          return
        }
        upstream.send(message)
      })
      upstream.onMessage((message) => {
        if (typeof message !== 'string' && message.includes('OwnerInventory')) {
          initialInventory ??= message
          if (holdInventory) {
            heldInventory = message
            return
          }
        }
        client.send(message)
      })
    }
  )

  async function walkToPrompt(prompt) {
    await stage.focus()
    await page.keyboard.down('ArrowLeft')
    try {
      await expect(prompt).toBeVisible({ timeout: 6000 })
    } finally {
      await page.keyboard.up('ArrowLeft')
    }
  }

  try {
    const credentials = { username: 'hud_' + suffix, password: 'production HUD fixture password' }
    expect((await post(page, baseURL, 'register', credentials)).status()).toBe(201)
    expect((await post(page, baseURL, 'login', credentials)).status()).toBe(200)
    const created = await post(page, baseURL, 'characters', { name: primary })
    expect(created.status()).toBe(201)
    const { characterId } = await created.json()
    expect((await post(page, baseURL, 'characters', { name: secondary })).status()).toBe(201)
    await db.db.$client.query('update characters set exp_within_level = 40, currency = 100 where id = $1', [characterId])
    await page.goto('/account')
    await choose(primary)
    await expect(map).toHaveText('Forest Entrance')
    await expect(hud.getByText(primary, { exact: true })).toBeVisible()
    await expect(hud.getByText('HP 50 / 50')).toBeVisible()
    await expect(hud.getByLabel('目前 MP')).toHaveText('MP 30 / 30')
    await expect(hud.getByText('EXP 40/100 (40.0%)')).toBeVisible()
    const exp = hud.getByRole('progressbar', { name: 'EXP' })
    await expect(exp).toHaveAttribute('aria-valuenow', '40')
    const expFill = exp.locator('.gameplay-exp-fill')
    const expGlow = expFill.locator('.gameplay-exp-glow')
    await expect(expFill).toHaveCSS('background-image', /linear-gradient\((?:90deg|to right),/)
    await expect(expFill).toHaveCSS('transition-timing-function', 'cubic-bezier(0.22, 1, 0.36, 1)')
    await expect(expGlow).toHaveCSS('animation-timing-function', 'cubic-bezier(0.45, 0, 0.55, 1)')
    await expGlow.evaluate((element) => element.decode())
    expect(
      await expFill.evaluate((element) => {
        const fill = element.getBoundingClientRect()
        const glow = element.querySelector('img').getBoundingClientRect()
        return (fill.right - (glow.left + glow.width / 2)) / glow.width
      })
    ).toBeCloseTo(0, 2)
    const level = hud.getByText('Lv. 1', { exact: true })
    await expect(level).toBeVisible()
    await expect(level).toHaveCSS('background-image', /hud-level-badge\.[a-f0-9]+\.png/)
    expect(
      await level.evaluate((element) => {
        const range = element.ownerDocument.createRange()
        range.selectNodeContents(element)
        const text = range.getBoundingClientRect()
        const frame = element.getBoundingClientRect()
        return Math.abs(text.left + text.width / 2 - (frame.left + frame.width / 2))
      })
    ).toBeLessThan(1)
    await expect(gold).toHaveText('金幣 100')
    await expect(hpPotions).toHaveText('×5')
    await expect(mpPotions).toHaveText('×3')
    await expect(page.getByLabel('碰撞圖例')).toHaveCount(0)
    await expect(page.getByLabel('同房角色數')).toHaveCount(0)
    const minimap = page.locator('.playground-minimap')
    await expect(minimap).toBeVisible()
    const world = await stage.locator('canvas').boundingBox()
    const readout = await hud.locator('.gameplay-readout').boundingBox()
    expect(world.y + world.height).toBeGreaterThanOrEqual(readout.y + readout.height - 1)
    await expect(hud.locator('.gameplay-vital-track > div').first()).toHaveCSS(
      'transition-timing-function',
      'cubic-bezier(0.22, 1, 0.36, 1)'
    )
    const menuButton = hud.getByRole('button', { name: 'MENU' })
    await activate(menuButton)
    await expect(hud.getByRole('button', { name: '系統設定' })).toBeVisible()
    if (touch) {
      const controls = await hud.getByRole('group', { name: '觸控操作' }).boundingBox()
      const status = await hud.locator('.gameplay-readout').boundingBox()
      const overview = await minimap.boundingBox()
      expect(overview.y + overview.height).toBeLessThan(controls.y)
      expect(controls.y + controls.height).toBeLessThan(status.y)
      expect(status.y + status.height).toBeLessThanOrEqual(375)
      expect(await page.evaluate(() => globalThis.document.documentElement.scrollWidth)).toBe(667)
    }
    await page.screenshot({ path: info.outputPath(touch ? 'landscape.png' : 'desktop.png'), scale: 'css' })

    await activate(menuButton)
    await stage.focus()
    await page.keyboard.down('ArrowLeft')
    await activate(menuButton)
    await activate(hud.getByRole('button', { name: '物品欄（I）' }))
    await page.keyboard.up('ArrowLeft')
    const bag = page.getByRole('dialog', { name: '物品欄' })
    await expect(bag).toBeVisible()
    await activate(bag.getByRole('button', { name: '關閉' }))
    await expect(stage).toBeFocused()
    await activate(menuButton)
    await activate(hud.getByRole('button', { name: '能力點數（K）' }))
    const ap = page.getByRole('dialog', { name: '能力點數' })
    await expect(ap).toBeVisible()
    await activate(ap.getByRole('button', { name: '關閉' }))
    await expect(stage).toBeFocused()

    async function travel(mapId, portalId, destination, key) {
      const { bounds } = loadGrayboxGameData()
        .tiledMaps.find(({ id }) => id === mapId)
        .portals.find(({ id }) => id === portalId)
      const center = bounds.origin.x + bounds.width / 2
      const marker = minimap.locator('svg g')
      await stage.focus()
      await page.keyboard.down(key)
      try {
        await expect
          .poll(
            async () => {
              const transform = await marker.getAttribute('transform')
              const x = Number(transform?.slice('translate('.length).split(' ')[0])
              return key === 'ArrowRight' ? x >= center - 20 : x <= center + 20
            },
            { intervals: [20] }
          )
          .toBe(true)
      } finally {
        await page.keyboard.up(key)
      }
      await expect(page.getByText('按 ↑／W 或點觸控 ↑ 進入傳送門')).toBeVisible()
      await expect
        .poll(
          async () => {
            if ((await map.textContent()) === destination) return true
            if (touch) await activate(hud.getByRole('button', { name: '進入傳送門' }))
            else await page.keyboard.press('ArrowUp')
            return false
          },
          { intervals: [300], timeout: 10_000 }
        )
        .toBe(true)
    }
    await travel('m1', 'p_to_village', 'Village', 'ArrowLeft')
    const guidePrompt = page.getByText('按 E 或點觸控「互動」與 Guide 對話')
    if (!(await guidePrompt.isVisible())) await walkToPrompt(guidePrompt)
    if (touch) await activate(hud.getByRole('button', { name: '互動' }))
    else await page.keyboard.press('KeyE')
    const guide = page.getByRole('dialog', { name: 'Guide' })
    await activate(guide.getByRole('button', { name: '藥水商店' }))
    const shop = page.getByRole('dialog', { name: '藥水商店' })
    holdPurchase = true
    holdInventory = true
    await activate(shop.getByRole('button', { name: '購買', exact: true }))
    await expect(shop.getByRole('status')).toHaveText('等待伺服器確認…')
    await expect.poll(() => Boolean(heldPurchase)).toBe(true)
    await expect(gold).toHaveText('金幣 100')
    await expect(hpPotions).toHaveText('×5')
    holdPurchase = false
    server.send(heldPurchase)
    await expect.poll(() => Boolean(heldInventory)).toBe(true)
    await expect(gold).toHaveText('金幣 100')
    await expect(hpPotions).toHaveText('×5')
    holdInventory = false
    socket.send(heldInventory)
    await expect(shop.getByRole('status')).toHaveText('購買成功')
    await expect(gold).toHaveText('金幣 80')
    await expect(hpPotions).toHaveText('×6')
    socket.send(initialInventory)
    await expect(gold).toHaveText('金幣 80')
    await expect(hpPotions).toHaveText('×6')
    await activate(shop.getByRole('button', { name: '關閉' }))

    await activate(hud.getByRole('button', { name: 'HP 藥水', exact: true }))
    await expect(consume).toHaveText('數值已滿')
    await expect(hpPotions).toHaveText('×6')

    await travel('village', 'p_to_m1', 'Forest Entrance', 'ArrowRight')
    await expect(minimap).toContainText('Forest Entrance')
    await expect(gold).toHaveText('金幣 80')
    await stage.focus()
    await page.keyboard.press('ArrowLeft', { delay: 80 })
    await activate(hud.getByRole('button', { name: 'Fire Burst' }))
    await expect(hud.getByLabel('目前 MP')).toHaveText('MP 29 / 30')
    await activate(hud.getByRole('button', { name: 'MP 藥水', exact: true }))
    await expect(consume).toHaveText('已使用藥水')
    await expect(mpPotions).toHaveText('×2')
    await expect(hud.getByLabel('目前 MP')).toHaveText('MP 30 / 30')

    const before = connections
    const resume = Promise.withResolvers()
    beforeMatchmaking = () => resume.promise
    cutSockets()
    try {
      await expect(stage.getByText('正在重連，保留原角色…')).toBeVisible()
      await expect(minimap).toBeHidden()
      await expect(gold).toHaveText('金幣 80')
      await expect(mpPotions).toHaveText('×2')
      await expect(hud.getByRole('button', { name: 'Fire Burst' })).toBeDisabled()
    } finally {
      resume.resolve(true)
    }
    await expect.poll(() => connections).toBeGreaterThan(before)
    beforeMatchmaking = undefined
    await expect(minimap).toContainText('Forest Entrance')
    await expect(gold).toHaveText('金幣 80')
    await expect(mpPotions).toHaveText('×2')
    if (!touch) {
      await stage.focus()
      await page.keyboard.down('ArrowRight')
      try {
        await expect(hud.getByText('已倒下，等待返回 Village')).toBeVisible({ timeout: 12_000 })
        await expect(hud.getByText('HP 0 / 50')).toBeVisible()
      } finally {
        await page.keyboard.up('ArrowRight')
      }
      await expect(map).toHaveText('Village', { timeout: 10_000 })
      await expect(hud.getByText('HP 50 / 50')).toBeVisible()
      await expect(gold).toHaveText('金幣 80')
      await expect(mpPotions).toHaveText('×2')
    }

    await activate(page.getByRole('button', { name: '返回選角' }))
    await expect(hud).toHaveCount(0)
    await choose(secondary)
    await expect(hud.getByText(secondary, { exact: true })).toBeVisible()
    await expect(gold).toHaveText('金幣 0')
    socket.send(heldInventory)
    await activate(hud.getByRole('button', { name: 'HP 藥水', exact: true }))
    await expect(consume).toHaveText('數值已滿')
    await expect(gold).toHaveText('金幣 0')
    await expect(mpPotions).toHaveText('×3')
    await activate(page.getByRole('button', { name: '返回選角' }))
    await choose(primary)
    await expect(gold).toHaveText('金幣 80')
    await expect(mpPotions).toHaveText('×2')
    if (!touch) {
      await activate(menuButton)
      await activate(hud.getByRole('button', { name: '物品欄（I）' }))
      await expect(bag).toBeVisible()
      beforeMatchmaking = async () => false
      cutSockets()
      await expect(stage.getByText('正在重連，保留原角色…')).toBeAttached()
      await page.clock.fastForward(31_000)
      await expect(stage.getByRole('alert')).toContainText('重連已逾時')
      await expect(bag).toBeHidden()
      await expect(hud).toHaveCount(0)
    }
    await activate(page.getByRole('button', { name: '登出', exact: true }))
    await expect(hud).toHaveCount(0)
    await expect(page.getByRole('button', { name: '登入', exact: true })).toBeVisible()
  } finally {
    cutSockets()
    const closed = once(proxy, 'close')
    proxy.close()
    await closed
    await db.close()
  }
})
