import { test as base, expect } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { URL } from 'node:url'

async function post(request, origin, operation, data) {
  const { csrfToken } = await (await request.get('/api/auth/csrf')).json()
  return request.post(`/api/auth/${operation}`, { headers: { Origin: origin, 'X-CSRF-Token': csrfToken }, data })
}

const test = base.extend({
  playLeases: async ({ context, baseURL }, use) => {
    const epochs = new Set()
    await use(epochs)
    for (const sessionEpoch of epochs) {
      const response = await post(context.request, baseURL, 'play/end', { sessionEpoch })
      expect([204, 401]).toContain(response.status())
    }
  },
})

function choose(tab, name) {
  return tab.getByRole('button', { name: `選擇 ${name}` })
}

async function select(tab, name, activate, playLeases) {
  const awaiting = tab.waitForResponse((response) => response.url().endsWith('/api/auth/characters/select'))
  await activate(choose(tab, name))
  const response = await awaiting
  if (response.ok()) playLeases.add((await response.json()).sessionEpoch)
  return response.status()
}

test('creates a Beginner and enters Forest Entrance with the chosen character', async ({ page, baseURL, playLeases }, info) => {
  const mobile = info.project.name !== 'desktop'
  const username = mobile ? 'touch_character' : 'desktop_character'
  const name = mobile ? '旅人二號' : '旅人一號'
  const password = 'character fixture password'
  const activate = (button) => (mobile ? button.tap() : button.click())
  await page.goto('/account')
  expect((await page.request.get('/api/auth/characters')).status()).toBe(401)
  expect((await post(page.request, baseURL, 'register', { username, password })).status()).toBe(201)
  await page.getByLabel('帳號', { exact: true }).fill(username)
  await page.getByLabel('密碼', { exact: true }).fill(password)
  await activate(page.getByRole('button', { name: '登入', exact: true }))
  await expect(page.getByText('空角色欄位')).toHaveCount(3)
  const invalid = await post(page.request, baseURL, 'characters', { name: '🎮' })
  expect(invalid.status()).toBe(400)
  expect(await invalid.json()).toEqual({ error: 'INVALID_NAME' })
  const extraFields = await post(page.request, baseURL, 'characters', { name, currency: 100 })
  expect(await extraFields.json()).toEqual({ error: 'invalid_request' })
  await page.getByLabel('角色名稱').fill(name)
  await activate(page.getByRole('button', { name: '建立 Beginner' }))
  await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText('Lv. 1 Beginner')
  await expect(page.getByText('空角色欄位')).toHaveCount(2)
  expect(await page.locator('main').evaluate((main) => main.scrollWidth <= main.clientWidth)).toBe(true)

  const joinRequest = page.waitForRequest((request) => request.url().includes('/matchmake/joinOrCreate/'))
  const webSocket = page.waitForEvent('websocket', (socket) => socket.url().includes('/multiplayer/'))
  expect(await select(page, name, activate, playLeases)).toBe(200)
  const sent = await joinRequest
  expect(new URL(sent.url()).search).toBe('')
  expect((await webSocket).url().includes(sent.postDataJSON().joinTicket)).toBe(false)
  await expect(page.getByLabel('目前地圖')).toHaveText('Forest Entrance')
  await expect(page.locator('.gameplay-divider')).toHaveCSS('background-image', /hud-identity-divider/)
  const forest = page.locator('[data-parallax-textures]')
  await expect(forest).toHaveAttribute('data-parallax-textures', '4')
  await expect(forest).toHaveAttribute('data-terrain-cells', /^[1-9]\d*$/)
  await expect(page.getByText('HP 50 / 50', { exact: true })).toBeVisible()
  await expect(page.getByLabel('目前 MP')).toHaveText('MP 30 / 30')
  await expect(page.getByLabel('同房角色數')).toHaveCount(0)
  await expect(page.getByLabel('Beginner 狀態').getByText('Lv. 1', { exact: true })).toBeVisible()
  await activate(page.getByRole('button', { name: '返回選角' }))
  await expect(page.getByRole('heading', { name: '角色選擇' })).toBeVisible()
})

test('rejects a competing tab while the original lease is live and allows selection after release', async ({
  page,
  context,
  baseURL,
  playLeases,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'The landscape project covers account navigation, creation and first entry with touch.')
  const credentials = { username: 'desktop_lease', password: 'play lease fixture password' }
  const name = '租約旅人'
  expect((await post(context.request, baseURL, 'register', credentials)).status()).toBe(201)
  expect((await post(context.request, baseURL, 'login', credentials)).status()).toBe(200)
  const created = await post(context.request, baseURL, 'characters', { name })
  expect(created.status()).toBe(201)
  const { characterId } = await created.json()
  await page.goto('/account')
  const other = await context.newPage()
  const click = (button) => button.click()
  try {
    await other.goto('/account')
    await expect(choose(other, name)).toBeEnabled()
    const socket = await test.step('join Forest Entrance in the original tab', async () => {
      await page.bringToFront()
      const webSocket = page.waitForEvent('websocket', (socket) => socket.url().includes('/multiplayer/'))
      expect(await select(page, name, click, playLeases)).toBe(200)
      const connection = await webSocket
      await expect(page.getByLabel('目前地圖')).toHaveText('Forest Entrance')
      await expect(page.getByLabel('Beginner 狀態').getByText('Lv. 1', { exact: true })).toBeVisible()
      return connection
    })

    await test.step('reject the second tab and keep the original socket', async () => {
      await other.bringToFront()
      expect(await select(other, name, click, playLeases)).toBe(409)
      await expect(other.getByRole('alert')).toContainText('SESSION_IN_USE')
      await page.bringToFront()
      expect(socket.isClosed()).toBe(false)
      await expect(page.getByLabel('目前地圖')).toHaveText('Forest Entrance')
      await expect(page.getByLabel('Beginner 狀態').getByText('Lv. 1', { exact: true })).toBeVisible()
    })

    await test.step('reload twice with rotated credentials and keep the lease', async () => {
      const selections = []
      page.on('request', (r) => {
        if (r.url().endsWith('/api/auth/characters/select')) selections.push(r.method())
      })
      for (let i = 0; i < 2; i++) {
        const rejoin = page.waitForRequest((r) => r.url().includes('/matchmake/joinById/'))
        await page.reload()
        await rejoin
        await expect(page.getByLabel('目前地圖')).toHaveText('Forest Entrance')
        await expect(page.getByLabel('Beginner 狀態').getByText('Lv. 1', { exact: true })).toBeVisible()
      }
      expect(selections).toEqual([])
      expect(await select(other, name, click, playLeases)).toBe(409)
    })
    await test.step('return to selection and acquire a new epoch from the second tab', async () => {
      await click(page.getByRole('button', { name: '返回選角' }))
      await expect(page.getByRole('heading', { name: '角色選擇' })).toBeVisible()
      await page.reload()
      await expect(choose(page, name)).toBeEnabled()
      const response = await post(other.request, baseURL, 'characters/select', { characterId })
      expect(response.status()).toBe(200)
      const { sessionEpoch } = await response.json()
      expect(playLeases.has(sessionEpoch)).toBe(false)
      playLeases.add(sessionEpoch)
    })
  } finally {
    await other.close()
  }
})

test('reload before first room binding releases the pending selection without logout', async ({ page, baseURL, playLeases }) => {
  const mobile = test.info().project.name !== 'desktop'
  const credentials = { username: mobile ? 'touch_pending_reload' : 'pending_reload', password: 'pending reload fixture password' }
  expect((await post(page.request, baseURL, 'register', credentials)).status()).toBe(201)
  expect((await post(page.request, baseURL, 'login', credentials)).status()).toBe(200)
  const name = mobile ? '重整旅人二' : '重整旅人'
  expect((await post(page.request, baseURL, 'characters', { name })).status()).toBe(201)
  await page.goto('/account')
  const click = (button) => button.click()
  let release
  const pending = new Promise((resolve) => {
    release = resolve
  })
  await page.route(
    '**/matchmake/joinOrCreate/**',
    async (route) => {
      await pending
      await route.abort().catch(() => {})
    },
    { times: 1 }
  )
  const joining = page.waitForRequest((r) => r.url().includes('/matchmake/joinOrCreate/'))
  try {
    expect(await select(page, name, click, playLeases)).toBe(200)
    await joining
    await page.reload()
  } finally {
    release()
  }
  await expect(choose(page, name)).toBeEnabled()
  expect(await select(page, name, click, playLeases)).toBe(200)
  await expect(page.getByLabel('目前地圖')).toHaveText('Forest Entrance')
  await click(page.getByRole('button', { name: '登出', exact: true }))
  await expect(page.getByRole('button', { name: '登入', exact: true })).toBeVisible()
  expect(await page.evaluate(() => globalThis.sessionStorage.getItem('viesma.play.v1') === null)).toBe(true)
})

test('configured multiplayer opens account sign-in without requesting a guest seat', async ({ page }) => {
  const guestRequests = []
  page.on('request', (request) => {
    if (request.url().endsWith('/matchmake/joinOrCreate/map')) guestRequests.push(request.url())
  })
  await page.goto('/')
  await page.getByLabel('場景模式').selectOption('multiplayer')
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByRole('heading', { name: '登入', exact: true })).toBeVisible()
  expect(guestRequests).toEqual([])
})

test('reload preserves the authenticated Crystal Cavern room and stationary checkpoint', async ({ page, baseURL, playLeases }, info) => {
  test.skip(info.project.name !== 'desktop', 'Keyboard portal traversal')
  test.setTimeout(60000)
  const credentials = { username: 'cavern_reload', password: 'cavern reload fixture password' }
  const name = '洞窟旅人'
  expect((await post(page.request, baseURL, 'register', credentials)).status()).toBe(201)
  expect((await post(page.request, baseURL, 'login', credentials)).status()).toBe(200)
  const created = await post(page.request, baseURL, 'characters', { name })
  expect(created.status()).toBe(201)
  const { characterId } = await created.json()
  await page.addInitScript((id) => {
    globalThis.__viesmaMovementSmoke = {
      targetCharacterId: id,
      record(event) {
        if (event.kind === 'checkpoint' && event.controller) {
          const {
            mapId,
            roomId,
            mapEpoch,
            controller: { x, y },
          } = event
          globalThis.checkpoint = { mapId, roomId, mapEpoch, x, y }
        }
      },
    }
  }, characterId)
  await page.goto('/account?multiplayerDiagnostics=1')
  expect(await select(page, name, (b) => b.click(), playLeases)).toBe(200)
  const map = page.getByLabel('目前地圖')
  const position = () => page.evaluate(() => globalThis.checkpoint)
  async function walk(key, x) {
    await page.getByRole('region', { name: '平台測試場' }).focus()
    await page.keyboard.down(key)
    try {
      await expect
        .poll(
          async () => {
            const p = await position()
            return key === 'ArrowRight' ? p?.x >= x : p?.x <= x
          },
          { intervals: [20], timeout: 15000 }
        )
        .toBe(true)
    } finally {
      await page.keyboard.up(key)
    }
  }
  async function travel(key, x, destination) {
    await walk(key, x)
    await expect
      .poll(
        async () => {
          if ((await map.textContent()) === destination) return true
          await page.keyboard.press('ArrowUp')
          return false
        },
        { intervals: [300], timeout: 8000 }
      )
      .toBe(true)
  }
  await expect(map).toHaveText('Forest Entrance', { timeout: 10000 })
  await travel('ArrowLeft', 218, 'Village')
  await travel('ArrowRight', 2760, 'Underground Cave')
  await walk('ArrowRight', 450)
  await page.waitForTimeout(500)
  const before = await position()
  expect(before.mapId).toBe('m4')
  expect(before.x).toBeGreaterThan(400)
  await page.reload()
  await expect(map).toHaveText('Underground Cave', { timeout: 12000 })
  const after = await position()
  expect(after).toEqual(before)
  await expect(page.locator('.playground-canvas')).toHaveAttribute('data-multiplayer-character-id', characterId)
  await writeFile(
    info.outputPath('checkpoints.json'),
    JSON.stringify([before, after].map(({ x, y, mapId, mapEpoch }) => ({ x, y, mapId, mapEpoch })))
  )
  await page.screenshot({ path: info.outputPath('cavern-reload.png') })
})
