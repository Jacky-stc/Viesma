import { expect, test } from '@playwright/test'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { createConnection, createServer } from 'node:net'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import { clearTimeout, setTimeout } from 'node:timers'
import { createPostgresDatabase, readPostgresConfig } from '../../packages/persistence/dist/index.js'

async function post(page, origin, operation, data) {
  const { csrfToken } = await (await page.request.get('/api/auth/csrf')).json()
  return page.request.post('/api/auth/' + operation, { headers: { Origin: origin, 'X-CSRF-Token': csrfToken }, data })
}

const recovery = process.env.VIESMA_RECOVERY_BROWSER === '1'
const impaired = process.env.VIESMA_NETWORK_BROWSER === '1'

function simulateNetwork(client, server, streams) {
  function pipe(from, to, stats) {
    const queue = []
    let timer
    function drain() {
      while (queue.length && queue[0].deadline <= performance.now()) {
        const { data, received } = queue.shift()
        stats.maxDelay = Math.max(stats.maxDelay, performance.now() - received)
        to.write(data)
      }
      if (!queue.length && from.readableEnded) return to.end()
      if (!queue.length) return
      timer = setTimeout(drain, Math.ceil(queue[0].deadline - performance.now()))
    }
    from.on('data', (data) => {
      const now = performance.now()
      const seq = ++stats.sent
      const retry = seq % 100 === 0
      if (retry) stats.delayed++
      // Reliable ordered delivery. One simulated retransmission per 100 TCP chunks.
      queue.push({ data, received: now, deadline: now + 75 + ((seq * 13) % 31) - 15 + (retry ? 150 : 0) })
      stats.peak = Math.max(stats.peak, queue.length)
      if (queue.length === 1) drain()
    })
    from.on('end', () => {
      if (!queue.length) to.end()
    })
    to.on('close', () => clearTimeout(timer))
  }
  pipe(client, server, streams[0])
  pipe(server, client, streams[1])
}
const scenario = impaired
  ? 'completes the authenticated economy loop with delayed ordered gameplay traffic'
  : recovery
    ? 'recovers authenticated combat and equipment across disconnect and server restart'
    : 'commits authenticated combat, pickup, AP, a Village purchase and equipment across play sessions'
test(scenario, async ({ page, baseURL }, info) => {
  test.skip(info.project.name !== 'desktop', 'The economy walkthrough is a focused desktop scenario.')
  test.setTimeout(impaired ? 100_000 : 60_000)
  const streams = impaired && [
    { sent: 0, delayed: 0, peak: 0, maxDelay: 0 },
    { sent: 0, delayed: 0, peak: 0, maxDelay: 0 },
  ]
  await page.setViewportSize({ width: 800, height: 450 })
  const connection = createPostgresDatabase(readPostgresConfig(process.env))
  const sql = (statement, args) => connection.db.$client.query(statement, args)
  const credentials = { username: 'economy_' + randomUUID().slice(0, 8), password: 'durable economy browser fixture' }
  const name = '經濟' + credentials.username.slice(-6)
  const surface = page.getByRole('region', { name: '平台測試場' })
  const canvas = page.locator('.playground-canvas')
  const map = page.getByLabel('目前地圖')
  const hud = page.getByLabel('Beginner 狀態')
  const position = async () => {
    const x = await canvas.getAttribute('data-local-authority-x')
    return x === null ? NaN : Number(x)
  }
  async function walkTo(x, tolerance = 42) {
    await surface.focus()
    await expect.poll(async () => Number.isFinite(await position())).toBe(true)
    const current = await position()
    if (Math.abs(x - current) <= tolerance) return
    const right = x > current
    const key = right ? 'ArrowRight' : 'ArrowLeft'
    await page.keyboard.down(key)
    try {
      await expect
        .poll(async () => (right ? (await position()) >= x - tolerance : (await position()) <= x + tolerance), {
          intervals: [20],
          timeout: 7000,
        })
        .toBe(true)
    } finally {
      await page.keyboard.up(key)
    }
  }
  async function portal(x, destination) {
    if (impaired) {
      // Wait for the delayed stop input and authoritative patch. Correct overshoot
      // with short normal key presses before triggering the portal.
      const center = destination === 'Village' ? 196 : 1092
      await walkTo(center, 60)
      for (let attempt = 0; attempt < 6; attempt++) {
        await page.waitForTimeout(550)
        const dx = center - (await position())
        if (Math.abs(dx) <= 50) break
        await page.keyboard.press(dx > 0 ? 'ArrowRight' : 'ArrowLeft', { delay: 140 })
      }
      expect(Math.abs(center - (await position()))).toBeLessThanOrEqual(60)
    } else await walkTo(x, 28)
    await expect
      .poll(
        async () => {
          if ((await map.textContent()) === destination) return true
          await page.keyboard.press('ArrowUp')
          return false
        },
        { intervals: [300], timeout: 10_000 }
      )
      .toBe(true)
    await expect(page.getByLabel('同房角色數')).toHaveText('同房 1 人')
  }
  let epoch
  let server
  const sockets = new Set()
  let proxy
  let paused = false
  let backendPort
  function interrupt() {
    for (const socket of sockets) socket.destroy()
  }
  async function setupProxy() {
    const reservation = createServer().listen(0, '127.0.0.1')
    await once(reservation, 'listening')
    backendPort = String(reservation.address().port)
    reservation.close()
    await once(reservation, 'close')
    proxy = createServer({ allowHalfOpen: impaired }, (client) => {
      if (paused) return client.destroy()
      const upstream = createConnection({ host: '127.0.0.1', port: Number(backendPort), allowHalfOpen: impaired })
      const close = () => {
        client.destroy()
        upstream.destroy()
        sockets.delete(client)
      }
      sockets.add(client)
      client.on('error', close).on('close', impaired ? () => sockets.delete(client) : close)
      upstream.on('error', close)
      if (!impaired) upstream.on('close', close)
      if (streams) {
        client.once('data', (first) => {
          client.pause()
          client.unshift(first)
          if (/upgrade: websocket/i.test(first.toString('latin1'))) {
            upstream.write(client.read(first.length))
            upstream.once('data', (handshake) => {
              client.write(handshake)
              simulateNetwork(client, upstream, streams)
              client.resume()
            })
          } else client.pipe(upstream).pipe(client)
        })
      } else client.pipe(upstream).pipe(client)
    }).listen(Number(process.env.VIESMA_SERVER_PORT), '127.0.0.1')
    await once(proxy, 'listening')
  }
  async function start() {
    server = spawn(process.execPath, ['apps/server/dist/index.js'], {
      stdio: ['ignore', 'pipe', 'inherit'],
      windowsHide: true,
      env: { ...process.env, VIESMA_SERVER_PORT: backendPort },
    })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.once('exit', (code) => reject(new Error('Server exited during startup ' + code)))
      let output = ''
      server.stdout.setEncoding('utf8').on('data', (chunk) => {
        output = (output + chunk).slice(-2048)
        if (output.includes('Viesma server listening at')) resolve()
      })
    })
    expect((await globalThis.fetch('http://127.0.0.1:' + process.env.VIESMA_SERVER_PORT + '/__healthcheck')).ok).toBe(true)
  }
  async function stop() {
    if (!server || server.exitCode !== null || server.signalCode) return
    const exited = once(server, 'exit')
    server.kill('SIGKILL')
    await exited
  }
  try {
    if (recovery || impaired) {
      await setupProxy()
      await start()
    }
    await page.goto('/account?multiplayerDiagnostics=1')
    expect((await post(page, baseURL, 'register', credentials)).status()).toBe(201)
    await page.getByLabel('帳號', { exact: true }).fill(credentials.username)
    await page.getByLabel('密碼', { exact: true }).fill(credentials.password)
    await page.getByRole('button', { name: '登入', exact: true }).click()
    await expect(page.getByRole('heading', { name: '角色選擇' })).toBeVisible()

    const creating = page.waitForResponse(
      (response) => response.request().method() === 'POST' && response.url().endsWith('/api/auth/characters')
    )
    await page.getByLabel('角色名稱').fill(name)
    await page.getByRole('button', { name: '建立 Beginner' }).click()
    const created = await creating
    expect(created.status()).toBe(201)
    const { characterId } = await created.json()
    // Seed near-level-up progress, a short fight, purse and a distinguishable spare weapon.
    await sql('update characters set str = 120, exp_within_level = 90, currency = 100 where id = $1', [characterId])
    await sql(
      "insert into inventory_items (character_id, item_instance_id, definition_id, quantity, metadata, bag_slot) values ($1, $2, 'training_sword', 1, '{}', 2)",
      [characterId, 'browser-spare:' + characterId]
    )

    async function enter() {
      const response = page.waitForResponse((value) => value.url().endsWith('/api/auth/characters/select'))
      await page.getByRole('button', { name: '選擇 ' + name }).click()
      const selection = await response
      expect(selection.ok()).toBe(true)
      epoch = (await selection.json()).sessionEpoch
      await expect(map).toHaveText('Village')
    }
    async function exit() {
      await page.getByRole('button', { name: '返回選角' }).click()
      await expect(page.getByRole('heading', { name: '角色選擇' })).toBeVisible()
      const lease = await sql('select status from play_sessions where session_epoch = $1', [epoch])
      expect(lease.rows).toEqual([{ status: 'CLOSED' }])
      epoch = undefined
    }
    const aggregate = async () =>
      (await sql('select level, exp_within_level, unspent_ap, str, currency, version from characters where id = $1', [characterId])).rows[0]
    await enter()
    await portal(1080, 'Forest Entrance')
    await expect
      .poll(
        async () => {
          const count = (await sql('select count(*)::int as count from reward_grants where character_id = $1', [characterId])).rows[0].count
          if (!count) await page.keyboard.press('KeyL')
          return count
        },
        { intervals: [320], timeout: 10_000 }
      )
      .toBeGreaterThan(0)
    await expect.poll(async () => (await aggregate()).level).toBe(2)

    const {
      rows: [drop],
    } = await sql(
      "select id, death_id, delivery_instance_id, x, y, currency_amount, expires_at from personal_loot where character_id = $1 and kind = 'currency' order by expires_at limit 1",
      [characterId]
    )
    expect(drop.currency_amount).toBeGreaterThan(0)
    if (recovery) {
      await surface.focus()
      await page.keyboard.press('KeyI')
      const bag = page.getByRole('dialog', { name: '物品欄' })
      await bag.getByRole('button', { name: /^背包槽 3 · Training Sword/ }).click()
      await bag.getByRole('button', { name: '裝備物品' }).click()
      await expect(bag.getByRole('status')).toHaveText('裝備已更新')
      await page.keyboard.press('KeyI')
      const before = await aggregate()
      const inventory = async () =>
        (await sql('select * from inventory_items where character_id=$1 order by item_instance_id,bag_slot', [characterId])).rows
      const saved = await inventory()
      const lease = async () =>
        (await sql('select status,connection_epoch,boot_id from play_sessions where session_epoch=$1', [epoch])).rows[0]
      const original = await lease()
      paused = true
      interrupt()
      await expect.poll(lease, { intervals: [10, 20, 30] }).toMatchObject({ status: 'GRACE', connection_epoch: original.connection_epoch })
      paused = false
      await expect.poll(lease).toMatchObject({
        status: 'ACTIVE',
        connection_epoch: expect.not.stringMatching(original.connection_epoch),
        boot_id: original.boot_id,
      })
      async function verify() {
        expect(await aggregate()).toEqual(before)
        expect(await inventory()).toEqual(saved)
        await expect(hud.getByText('Lv. 2', { exact: true })).toBeVisible()
        await surface.focus()
        await page.keyboard.press('KeyI')
        await expect(bag.getByRole('button', { name: '武器 · Training Sword' })).toBeVisible()
        await page.keyboard.press('KeyI')
      }
      await verify()
      const old = epoch
      await stop()
      await page.goto('about:blank')
      await start()
      expect((await lease()).status).toBe('CLOSED')
      await page.goto('/account?multiplayerDiagnostics=1')
      await enter()
      expect(epoch).not.toBe(old)
      expect((await lease()).boot_id).not.toBe(original.boot_id)
      await verify()
      await portal(1080, 'Forest Entrance')
      await expect
        .poll(
          async () =>
            (
              await sql('select id,death_id,delivery_instance_id,x,y,currency_amount,expires_at,state from personal_loot where id=$1', [
                drop.id,
              ])
            ).rows[0]
        )
        .toEqual({ ...drop, state: 'GROUND', delivery_instance_id: expect.not.stringMatching(new RegExp('^' + original.boot_id)) })
    }
    await walkTo(drop.x - 24, 42)
    await expect
      .poll(
        async () => {
          const { state } = (await sql('select state from personal_loot where id = $1', [drop.id])).rows[0]
          if (state === 'GROUND') await page.keyboard.press('KeyF')
          return state
        },
        { intervals: [320], timeout: 10_000 }
      )
      .toBe('PICKED')
    await expect(page.getByRole('status', { name: '拾取結果' })).toHaveText('拾取成功')
    await expect(hud.getByText('金幣 ' + (100 + drop.currency_amount), { exact: true })).toBeVisible()

    await surface.focus()
    if (recovery) {
      expect(
        (
          await sql("select count(*)::int n from command_receipts where session_epoch=$1 and type='pickup' and result_code='CONFIRMED'", [
            epoch,
          ])
        ).rows[0].n
      ).toBe(1)
      await exit()
      return
    }
    await page.keyboard.press('KeyK')
    const attributes = page.getByRole('dialog', { name: '能力點數' })
    await attributes.getByRole('spinbutton', { name: 'STR 配置' }).fill('1')
    await attributes.getByRole('button', { name: '配置 AP' }).click()
    await expect(attributes.getByRole('status')).toHaveText('能力點數已配置')
    await page.keyboard.press('KeyK')
    await expect(attributes).toBeHidden()

    await portal(180, 'Village')
    await walkTo(710, 24)
    await page.keyboard.press('KeyE')
    await page.getByRole('dialog', { name: 'Guide' }).getByRole('button', { name: '藥水商店' }).click()
    const shop = page.getByRole('dialog', { name: '藥水商店' })
    await shop.getByRole('button', { name: '購買', exact: true }).click()
    await expect(shop.getByRole('status')).toHaveText('購買成功')
    await page.getByRole('dialog', { name: '藥水商店' }).getByRole('button', { name: '關閉' }).click()
    await surface.focus()
    await page.keyboard.press('KeyI')
    const bag = page.getByRole('dialog', { name: '物品欄' })
    await bag.getByRole('button', { name: /^背包槽 3 · Training Sword/ }).click()
    await bag.getByRole('button', { name: '裝備物品' }).click()
    await expect(bag.getByRole('status')).toHaveText('裝備已更新')
    await page.keyboard.press('KeyI')
    await expect(bag).toBeHidden()

    const before = await aggregate()
    expect(before).toMatchObject({ level: 2, str: '121', currency: 80 + drop.currency_amount, unspent_ap: 4 })
    const items = async () =>
      (
        await sql(
          'select item_instance_id, definition_id, quantity, bag_slot, equipment_slot from inventory_items where character_id = $1 order by equipment_slot, bag_slot',
          [characterId]
        )
      ).rows
    const savedItems = await items()
    expect(savedItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ definition_id: 'hp_potion', quantity: 6 }),
        expect.objectContaining({ item_instance_id: 'browser-spare:' + characterId, equipment_slot: 'weapon' }),
      ])
    )
    const oldEpoch = epoch
    const receipts = (await sql('select type, result_code from command_receipts where session_epoch = $1 order by version', [oldEpoch]))
      .rows
    expect(receipts.filter(({ result_code }) => result_code === 'CONFIRMED').map(({ type }) => type)).toEqual([
      'pickup',
      'ap',
      'purchase',
      'equip',
    ])
    await portal(1080, 'Forest Entrance')
    await exit()
    await enter()
    expect(epoch).not.toBe(oldEpoch)
    expect(await aggregate()).toEqual(before)
    expect(await items()).toEqual(savedItems)
    await expect(hud.getByText('Lv. 2', { exact: true })).toBeVisible()
    await expect(hud.getByText('可用 AP 4', { exact: true })).toBeVisible()
    await expect(hud.getByText('金幣 ' + before.currency, { exact: true })).toBeVisible()
    await surface.focus()
    await page.keyboard.press('KeyI')
    await expect(bag.getByRole('button', { name: /背包槽 1 · HP Potion ×6/ })).toBeVisible()
    await expect(bag.getByRole('button', { name: '武器 · Training Sword' })).toBeVisible()
    await page.keyboard.press('KeyI')
    await exit()
    const grants = (await sql('select death_id, exp, resulting_version from reward_grants where character_id = $1', [characterId])).rows
    const path = info.outputPath('committed-economy.json')
    await writeFile(
      path,
      JSON.stringify({ fixture: 'seeded STR, EXP, purse and spare sword', before, savedItems, receipts, grants, loot: drop }, null, 2)
    )
    await info.attach('committed-economy', { path, contentType: 'application/json' })
    if (streams) {
      await writeFile(info.outputPath('network.json'), JSON.stringify(streams))
      for (const stream of streams) expect(stream.delayed).toBeGreaterThan(0)
    }
  } finally {
    if (recovery || impaired) {
      await stop()
      interrupt()
      proxy?.close()
    } else if (epoch) await post(page, baseURL, 'play/end', { sessionEpoch: epoch })
    await connection.close()
  }
})
