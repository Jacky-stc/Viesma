import { Buffer } from 'node:buffer'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { beforeAll, expect, it } from 'vitest'
import { createPasswordHasher } from '../../../apps/server/src/auth/password.ts'
import { authHttp } from '../../../apps/server/test/auth-fixture.mjs'
import { createPostgresAccountRepository, createPostgresSessionRepository } from '../src/index.ts'
import { database } from './fixture.mjs'

const user = { username: 'Player_One', password: ' 🎮 a private password  ' }
const cookie = '__Host-viesma-session'
const tokenHash = (token) => createHash('sha256').update(token).digest('hex')
let passwords

beforeAll(async () => {
  passwords = await createPasswordHasher()
})

async function authDatabase() {
  const { db } = await database()
  const accounts = createPostgresAccountRepository(db)
  const sessions = createPostgresSessionRepository(db)
  const browser = await authHttp({ accounts, sessions, passwords })
  return { sql: (query, args) => db.$client.query(query, args), browser, sessions }
}

it('normalizes ASCII handles, enforces credential bounds, and safely commits just one simultaneous registration', async () => {
  const { sql, browser } = await authDatabase()
  const client = browser()
  const csrf = await client.csrf()
  for (const username of ['ab', 'x'.repeat(25), 'abc\n', ' aBc', 'Ａbc', 'Kbc']) {
    const response = await client.post('register', { ...user, username }, {}, csrf)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_username' })
  }
  for (const password of ['😸'.repeat(11), '😸'.repeat(129), 'a'.repeat(12) + '\uD800']) {
    const response = await client.post('register', { ...user, password }, {}, csrf)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_password' })
  }
  const attempts = await Promise.all([
    client.post('register', user, {}, csrf),
    client.post('register', { ...user, username: user.username.toLowerCase() }, {}, csrf),
  ])
  expect(attempts.map(({ status }) => status).sort()).toEqual([201, 409])
  for (const response of attempts) {
    expect(response.headers.getSetCookie()).toEqual([])
    expect(await response.json()).toEqual(response.status === 201 ? { username: 'player_one' } : { error: 'username_taken' })
  }
  const accounts = await sql('select normalized_handle, password_hash from accounts')
  expect(accounts.rows).toHaveLength(1)
  expect(accounts.rows[0].normalized_handle).toBe('player_one')
  const encoded = accounts.rows[0].password_hash
  expect(encoded).toMatch(/^\$argon2id\$v=19\$m=32768,t=3,p=1\$/)
  expect(encoded).not.toContain(user.password)
  expect(await passwords.verify(encoded, user.password)).toBe(true)
  expect(await passwords.verify(encoded, user.password.trim())).toBe(false)
  expect((await sql('select id from characters')).rowCount).toBe(0)
  expect((await sql('select token_hash from auth_sessions')).rowCount).toBe(0)

  for (const [username, password] of [
    ['abc', '😸'.repeat(12)],
    ['w'.repeat(24), '😸'.repeat(128)],
  ]) {
    // Exercise the full escaped JSON size, including both code units of each supplementary code point.
    const escaped = JSON.stringify({ username, password }).replaceAll('😸', '\\ud83d\\ude38')
    expect((await client.post('register', escaped, {}, csrf)).status).toBe(201)
  }
})

it('returns equivalent login failures, persists only token hashes, and rejects expired or revoked cookies on replay', async () => {
  const { sql, browser, sessions } = await authDatabase()
  const client = browser()
  expect((await client.post('register', user)).status).toBe(201)
  const anonCsrf = await client.csrf()
  for (const input of [
    { ...user, password: user.password.trim() },
    { ...user, username: 'unknown_player' },
  ]) {
    const response = await client.post('login', input, {}, anonCsrf)
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'invalid_credentials' })
    expect(response.headers.getSetCookie()).toEqual([])
  }
  expect((await sql('select token_hash from auth_sessions')).rowCount).toBe(0)

  const login = await client.post('login', user, {}, anonCsrf)
  expect(login.status).toBe(200)
  expect(await login.json()).toEqual({ account: { username: 'player_one' } })
  expect(login.headers.getSetCookie()).toEqual([
    expect.stringMatching(/^__Host-viesma-session=[\w-]{43}; Max-Age=86400; Path=\/; Expires=.+; HttpOnly; Secure; SameSite=Lax$/),
  ])
  const first = client.cookies.get(cookie)
  expect(Buffer.from(first, 'base64url')).toHaveLength(32)
  const {
    rows: [row],
  } = await sql(`select a.id, s.token_hash, s.revoked_at,
    extract(epoch from (s.expires_at - clock_timestamp()))::integer as ttl
    from auth_sessions s join accounts a on s.account_id = a.id`)
  expect(row).toMatchObject({ token_hash: tokenHash(first), revoked_at: null })
  expect(row.ttl).toBeGreaterThan(86_390)
  expect(row.ttl).toBeLessThanOrEqual(86_400)
  expect(await sessions.findAuthSession(row.token_hash)).toEqual({ accountId: row.id, normalizedHandle: 'player_one' })
  expect(await (await client.request('session')).json()).toEqual({ account: { username: 'player_one' } })
  expect((await client.post('logout', {}, {}, anonCsrf)).status).toBe(403)

  const replay = browser()
  replay.cookies.set(cookie, first)
  // A failed replacement rolls back the old session revocation.
  await expect(sessions.createAuthSession(randomUUID(), 'unusable-hash', 60_000, row.token_hash)).rejects.toThrow()
  expect(await (await replay.request('session')).json()).toEqual({ account: { username: 'player_one' } })
  expect((await client.post('login', user)).status).toBe(200)
  const second = client.cookies.get(cookie)
  expect(second).not.toBe(first)
  expect(await (await replay.request('session')).json()).toEqual({ account: null })

  const logout = await client.post('logout')
  expect(logout.status).toBe(204)
  expect(logout.headers.getSetCookie()).toEqual([
    expect.stringMatching(/^__Host-viesma-session=; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax$/),
    expect.stringContaining('__Host-viesma-csrf=;'),
  ])
  expect(client.cookies.has(cookie)).toBe(false)
  replay.cookies.set(cookie, second)
  expect(await (await replay.request('session')).json()).toEqual({ account: null })
  const revoked = await sql('select revoked_at from auth_sessions where token_hash = $1', [tokenHash(second)])
  expect(revoked.rows[0].revoked_at).toBeInstanceOf(Date)

  expect((await client.post('login', user)).status).toBe(200)
  const third = client.cookies.get(cookie)
  await sql("update auth_sessions set expires_at = clock_timestamp() - interval '1 millisecond' where token_hash = $1", [tokenHash(third)])
  for (const invalid of [third, 'nonsense', randomBytes(32).toString('base64url')]) {
    replay.cookies.set(cookie, invalid)
    expect(await (await replay.request('session')).json()).toEqual({ account: null })
  }
  const duplicate = await client.request('session', { headers: { Cookie: `${cookie}=${first}; ${cookie}=${third}` } })
  expect(await duplicate.json()).toEqual({ account: null })
})
