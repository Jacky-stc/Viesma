import { expect, test } from '@playwright/test'
import { URL } from 'node:url'

test('registers after redirecting the local alias, signs in and signs out', async ({ page, baseURL }, testInfo) => {
  const name = testInfo.project.name === 'desktop' ? 'Desktop_Player' : 'Mobile_Player'
  const password = ' a 🎮 test password '
  const account = new URL('/account', baseURL)
  const alias = new URL(account)
  alias.hostname = 'localhost'
  await page.goto(alias.href)
  await expect(page).toHaveURL(account.href)
  await expect(page.getByRole('heading', { name: '登入', exact: true })).toBeVisible()
  await expect(page.getByRole('main')).toHaveCSS('max-width', '496px')
  await page.getByRole('button', { name: '建立帳號' }).click()
  await page.getByLabel('帳號', { exact: true }).fill(name)
  await expect(page.getByLabel('密碼', { exact: true })).toHaveAttribute('autocomplete', 'new-password')
  await page.getByLabel('密碼', { exact: true }).fill(password)
  await page.getByLabel('確認密碼').fill('mismatched password')
  await page.getByRole('button', { name: '註冊' }).click()
  await expect(page.getByRole('alert')).toHaveText('兩次輸入的密碼不一致。')
  await page.getByLabel('確認密碼').fill(password)
  // The first submission can lose its CSRF token if a dev server restarts.
  await page.route(
    '**/api/auth/register',
    (route) => route.fulfill({ status: 403, headers: { 'X-Viesma-Dev-Auth-Failure': 'csrf-token' }, json: { error: 'forbidden' } }),
    { times: 1 }
  )
  await page.getByRole('button', { name: '註冊' }).click()
  await expect(page.getByRole('status')).toHaveText('帳號已建立，請登入。')
  await expect(page.getByLabel('密碼', { exact: true })).toHaveAttribute('autocomplete', 'current-password')
  await expect(page.getByLabel('帳號', { exact: true })).toHaveValue(name.toLowerCase())

  await page.getByLabel('密碼', { exact: true }).fill('wrong password value')
  await page.getByRole('button', { name: '登入' }).click()
  await expect(page.getByRole('alert')).toHaveText('帳號或密碼不正確。')
  await page.getByLabel('密碼', { exact: true }).fill(password)
  await page.getByRole('button', { name: '登入' }).click()
  await expect(page.getByRole('status')).toHaveText(`已登入 ${name.toLowerCase()}`)
  const cookies = await page.context().cookies()
  expect(cookies.find((cookie) => cookie.name === 'viesma-session')).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' })
  expect(await page.evaluate(() => [globalThis.localStorage.length, globalThis.sessionStorage.length, globalThis.document.cookie])).toEqual(
    [0, 0, '']
  )

  await page.reload()
  await expect(page.getByRole('status')).toHaveText(`已登入 ${name.toLowerCase()}`)
  const foreignRead = await page.request.get('/api/auth/session', { headers: { Origin: 'https://elsewhere.example' } })
  expect(foreignRead.status()).toBe(403)
  expect(foreignRead.headers()).not.toHaveProperty('access-control-allow-origin')
  await page.getByRole('button', { name: '登出' }).click()
  await expect(page.getByRole('status')).toHaveText('已登出。')
  expect((await page.context().cookies()).map(({ name }) => name)).not.toContain('viesma-session')
  await page.reload()
  await expect(page.getByRole('heading', { name: '登入', exact: true })).toBeVisible()
  expect(await page.locator('main').evaluate((main) => main.scrollWidth <= main.clientWidth)).toBe(true)
})

test('identifies a missing verification cookie in local development', async ({ page, context }) => {
  await page.goto('/account')
  await page.getByRole('button', { name: '建立帳號' }).click()
  await page.getByLabel('帳號', { exact: true }).fill('blocked_cookie_fixture')
  await page.getByLabel('密碼', { exact: true }).fill('test verification cookie')
  await page.getByLabel('確認密碼').fill('test verification cookie')
  await page.route('**/api/auth/csrf', async (route) => {
    const response = await route.fetch()
    const headers = response.headers()
    delete headers['set-cookie']
    await context.clearCookies({ name: 'viesma-csrf' })
    await route.fulfill({ status: response.status(), headers, body: await response.body() })
  })
  await page.getByRole('button', { name: '註冊', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('（csrf-cookie）')
})
