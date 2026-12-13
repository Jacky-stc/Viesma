import { expect, test } from '@playwright/test'

test('registers, signs in, restores a cookie session and signs out', async ({ page }, testInfo) => {
  const name = testInfo.project.name === 'desktop' ? 'Desktop_Player' : 'Mobile_Player'
  const password = ' a 🎮 test password '
  await page.goto('/account')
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
