import { Buffer } from 'node:buffer'
import { describe, expect, it, vi } from 'vitest'
import { readAuthConfig } from '../src/auth/config.ts'
import { createCredentialLimiter, credentialLimits } from '../src/auth/rate-limit.ts'
import { authHttp } from './auth-fixture.mjs'

const credentials = { username: 'Sample_User', password: ' do not expose this password 🎮 ' }

function dependencies() {
  return {
    accounts: { create: vi.fn(async () => true), findCredentials: vi.fn(async () => undefined) },
    sessions: { createAuthSession: vi.fn(), findAuthSession: vi.fn(), revokeAuthSession: vi.fn() },
    passwords: { hash: vi.fn(async () => 'test-hash'), verify: vi.fn(async () => false), dummyHash: 'test-dummy' },
  }
}

describe('account authentication HTTP boundaries', () => {
  it('requires exact origin, a CSRF cookie and header from the same context, and bounded JSON', async () => {
    const deps = dependencies()
    const browser = await authHttp(deps)
    const client = browser()
    const csrf = await client.csrf()
    const cases = [
      [
        client.post('register', credentials, { Origin: 'https://elsewhere.example', 'X-Forwarded-Host': 'viesma.example' }, csrf),
        403,
        'forbidden',
      ],
      [client.post('login', credentials, { Origin: '' }, csrf), 403, 'forbidden'],
      [client.post('login', credentials, { 'X-CSRF-Token': '' }, csrf), 403, 'forbidden'],
      [client.post('logout', {}, {}, 'A'.repeat(43)), 403, 'forbidden'],
      [client.post('logout', '', {}, csrf), 400, 'invalid_request'],
      [browser().post('register', credentials, {}, csrf), 403, 'forbidden'],
      [client.post('register', credentials, { 'Content-Type': 'text/plain' }, csrf), 415, 'unsupported_media_type'],
      [client.post('register', credentials, { 'Content-Encoding': 'gzip' }, csrf), 415, 'unsupported_media_type'],
      [client.post('register', '{' + credentials.password, {}, csrf), 400, 'invalid_request'],
      [client.post('register', { ...credentials, unknown: 1 }, {}, csrf), 400, 'invalid_request'],
      [client.post('register', { ...credentials, password: 'x'.repeat(2500) }, {}, csrf), 413, 'payload_too_large'],
    ]
    for (const [request, status, error] of cases) {
      const response = await request
      expect(response.status).toBe(status)
      expect(await response.json()).toEqual({ error })
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(response.headers.has('access-control-allow-origin')).toBe(false)
    }
    const malformedUtf8 = await client.request('login', {
      method: 'POST',
      body: Buffer.concat([Buffer.from('{"username":"sample_user","password":"123456789012'), Buffer.from([0xff]), Buffer.from('"}')]),
      headers: { Origin: 'https://viesma.example', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    })
    expect(malformedUtf8.status).toBe(400)
    for (const endpoint of ['session', 'csrf']) {
      const read = await client.request(endpoint, { headers: { 'Sec-Fetch-Site': 'same-site' } })
      expect(read.status).toBe(403)
    }
    expect(deps.accounts.create).not.toHaveBeenCalled()
    expect(deps.accounts.findCredentials).not.toHaveBeenCalled()
    expect(deps.sessions.revokeAuthSession).not.toHaveBeenCalled()
    expect(deps.passwords.hash).not.toHaveBeenCalled()
    expect(deps.passwords.verify).not.toHaveBeenCalled()
  })

  it('verifies the dummy hash and rate limits by normalized handle before authentication work', async () => {
    const deps = dependencies()
    const client = (await authHttp(deps))()
    const csrf = await client.csrf()
    for (let attempt = 0; attempt < credentialLimits.login.account; attempt++) {
      const username = attempt % 2 ? credentials.username.toUpperCase() : credentials.username.toLowerCase()
      const response = await client.post('login', { ...credentials, username }, { 'X-Forwarded-For': `203.0.113.${attempt}` }, csrf)
      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'invalid_credentials' })
    }
    const limited = await client.post('login', credentials, {}, csrf)
    expect(limited.status).toBe(429)
    expect(await limited.json()).toEqual({ error: 'rate_limited' })
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(deps.accounts.findCredentials.mock.calls).toEqual(Array.from({ length: 8 }, () => ['sample_user']))
    expect(deps.passwords.verify).toHaveBeenCalledTimes(8)
    expect(deps.passwords.verify).toHaveBeenCalledWith(deps.passwords.dummyHash, credentials.password)
    expect(deps.sessions.createAuthSession).not.toHaveBeenCalled()
  })

  it('ignores untrusted forwarded IPs and uses only the nearest forwarded IP from a configured local proxy', async () => {
    for (const trustLoopbackProxy of [false, true]) {
      const deps = dependencies()
      const client = (await authHttp(deps, { trustLoopbackProxy }))()
      const csrf = await client.csrf()
      for (let attempt = 0; attempt <= credentialLimits.register.ip; attempt++) {
        const response = await client.post(
          'register',
          { ...credentials, username: `test_${attempt}` },
          {
            'X-Forwarded-For': trustLoopbackProxy ? `203.0.113.${attempt}, 198.51.100.1` : `203.0.113.${attempt}`,
            Forwarded: `for=192.0.2.${attempt}`,
          },
          csrf
        )
        expect(response.status).toBe(attempt < credentialLimits.register.ip ? 201 : 429)
      }
      expect(deps.accounts.create).toHaveBeenCalledTimes(credentialLimits.register.ip)
      const other = await client.post('register', { ...credentials, username: 'another_user' }, { 'X-Forwarded-For': '198.51.100.2' }, csrf)
      expect(other.status).toBe(trustLoopbackProxy ? 201 : 429)
    }
  })

  it('bounds simultaneous expensive work across register and login and releases slots after failure', async () => {
    const deps = dependencies()
    const started = Promise.withResolvers()
    const release = Promise.withResolvers()
    let active = 0
    deps.passwords.verify.mockImplementation(async () => {
      if (++active === 2) started.resolve()
      await release.promise
      return false
    })
    const client = (await authHttp(deps))()
    const csrf = await client.csrf()
    const first = client.post('login', credentials, {}, csrf)
    const second = client.post('login', { ...credentials, username: 'another_user' }, {}, csrf)
    try {
      await started.promise
      const busy = await client.post('register', credentials, {}, csrf)
      expect(busy.status).toBe(503)
      expect(await busy.json()).toEqual({ error: 'auth_busy' })
      expect(deps.passwords.hash).not.toHaveBeenCalled()
    } finally {
      release.resolve()
      expect((await first).status).toBe(401)
      expect((await second).status).toBe(401)
    }
    expect((await client.post('register', credentials, {}, csrf)).status).toBe(201)
  })

  it('redacts backend errors and accepts a retry without retaining a busy slot', async () => {
    const deps = dependencies()
    const secretError = new Error(`DB values: ${credentials.password}, private-password-hash, private-session-token`)
    deps.accounts.findCredentials.mockRejectedValueOnce(secretError)
    const logger = vi.spyOn(globalThis.console, 'error').mockImplementation(() => {})
    try {
      const client = (await authHttp(deps))()
      const response = await client.post('login', credentials)
      expect(response.status).toBe(503)
      expect(await response.json()).toEqual({ error: 'auth_unavailable' })
      expect(logger.mock.calls).toEqual([['Viesma authentication request failed']])
      expect((await client.post('login', credentials)).status).toBe(401)
      expect(deps.sessions.createAuthSession).not.toHaveBeenCalled()
    } finally {
      logger.mockRestore()
    }
  })
})

it('fails closed at the limiter capacity and reclaims expired entries', () => {
  let now = 0
  const limit = createCredentialLimiter(() => now)
  for (let i = 0; i < 2048; i++) expect(limit('login', `ip${i}`, `handle${i}`)).toBe(0)
  expect(limit('login', 'other-ip', 'other-handle')).toBeGreaterThan(0)
  expect(limit('login', 'ip0', 'handle0')).toBe(0)
  now += credentialLimits.login.windowMs + 1
  expect(limit('login', 'other-ip', 'other-handle')).toBe(0)
})

it('defaults to secure cookies and limits the explicit HTTP override to non-production loopback', () => {
  expect(readAuthConfig({})).toBeUndefined()
  expect(() => readAuthConfig({ NODE_ENV: 'production' })).toThrow()
  expect(readAuthConfig({ NODE_ENV: 'production', VIESMA_AUTH_ORIGIN: 'https://viesma.example' })).toMatchObject({ secureCookies: true })
  const http = { VIESMA_AUTH_ORIGIN: 'http://127.0.0.1:5173', VIESMA_AUTH_LOOPBACK_HTTP: '1' }
  expect(readAuthConfig(http)).toMatchObject({ secureCookies: false })
  expect(() => readAuthConfig({ ...http, NODE_ENV: 'production' })).toThrow()
  expect(() => readAuthConfig({ ...http, VIESMA_AUTH_ORIGIN: 'http://viesma.example' })).toThrow()
  expect(() => readAuthConfig({ VIESMA_AUTH_ORIGIN: http.VIESMA_AUTH_ORIGIN })).toThrow()
})
