import { test as base, expect } from '@playwright/test'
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

    await test.step('return to selection and acquire a new epoch from the second tab', async () => {
      await click(page.getByRole('button', { name: '返回選角' }))
      await expect(page.getByRole('heading', { name: '角色選擇' })).toBeVisible()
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
