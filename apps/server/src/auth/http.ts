import type { AccountId, AccountRepository, AuthSessionRepository, CharacterId } from '@viesma/domain'
import {
  authApiPath,
  isValidAccountPassword,
  isWireId,
  normalizeAccountHandle,
  normalizeCharacterName,
  type AccountView,
  type AuthError,
  type AuthSessionView,
} from '@viesma/protocol'
import express, { type Application, type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express'
import { randomUUID } from 'node:crypto'
import { isIP } from 'node:net'
import type { AuthConfig } from './config.ts'
import type { PasswordHasher } from './password.ts'
import type { CharacterPlay } from './play.ts'
import { createCredentialLimiter, maxCredentialOperations } from './rate-limit.ts'
import { createAuthSecurity, hashSessionToken, randomToken, sessionLifetimeMs } from './security.ts'

interface AuthDependencies {
  readonly accounts: AccountRepository
  readonly sessions: AuthSessionRepository
  readonly passwords: PasswordHasher
  readonly play?: { readonly service: CharacterPlay; readonly enabled: boolean } | undefined
}

type CredentialResponse = Response<AccountView | AuthSessionView | AuthError>

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clientIp(req: Request) {
  const candidate = req.ip ?? ''
  const address = (isIP(candidate) ? candidate : (req.socket.remoteAddress ?? '')).replace(/^::ffff:(?=\d)/, '')
  return address || 'unknown'
}

export function mountAccountAuth(app: Application, config: AuthConfig, { accounts, sessions, passwords, play }: AuthDependencies) {
  const api = express()
  api.disable('x-powered-by')
  api.disable('etag')
  api.set(
    'trust proxy',
    (address: string, hop: number) => config.trustLoopbackProxy && hop === 0 && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)
  )
  const security = createAuthSecurity(config)
  const limit = createCredentialLimiter()
  let pendingCredentials = 0

  async function lookupAccount(req: Request, tokenHash = security.sessionHash(req.get('Cookie'))) {
    return tokenHash ? sessions.findAuthSession(tokenHash) : undefined
  }

  api.use((_req, res, next) => {
    // Colyseus sets permissive matchmaking CORS headers before dispatching to Express.
    for (const name of res.getHeaderNames()) {
      if (name.startsWith('access-control-')) res.removeHeader(name)
    }
    res.set('Cache-Control', 'no-store')
    next()
  })
  function sendForbidden(req: Request, res: Response<AuthError>, reason: 'origin' | 'csrf-cookie' | 'csrf-token') {
    if (!config.secureCookies) {
      res.set('X-Viesma-Dev-Auth-Failure', reason)
      if (reason === 'origin') {
        const header = req.get('Origin')
        const source = URL.parse(header ?? '')
        const origin = source?.origin ?? (header ? (header === 'null' ? 'null' : 'invalid') : 'missing')
        const site = req.get('Sec-Fetch-Site')
        res.set(
          'X-Viesma-Dev-Auth-Source',
          `${req.method} origin=${origin}; expected=${config.origin}; site=${
            site && ['same-origin', 'same-site', 'cross-site', 'none'].includes(site) ? site : 'missing'
          }`
        )
      }
    }
    res.status(403).json({ error: 'forbidden' })
  }

  const requireRead: RequestHandler = (req, res: Response<AuthError>, next) => {
    if (!security.verifyRead(req)) {
      sendForbidden(req, res, 'origin')
      return
    }
    next()
  }
  api.get('/csrf', requireRead, security.issueCsrf)
  api.get('/session', requireRead, async (req, res: Response<AuthSessionView>) => {
    const account = await lookupAccount(req)
    res.json({ account: account ? { username: account.normalizedHandle } : null })
  })

  const readJson = express.json({
    limit: '2kb',
    inflate: false,
    verify(_req, _res, bytes, encoding) {
      if (encoding !== 'utf-8') throw new Error('Invalid JSON encoding')
      if (!new TextDecoder('utf-8', { fatal: true }).decode(bytes)) throw new Error('Empty JSON body')
    },
  })

  const requireMutation: RequestHandler = (req, res: Response<AuthError>, next) => {
    const failure = security.mutationFailure(req)
    if (failure) {
      sendForbidden(req, res, failure)
      return
    }
    next()
  }

  const requireJson: RequestHandler = (req, res: Response<AuthError>, next) => {
    if (!req.is('application/json')) {
      res.status(415).json({ error: 'unsupported_media_type' })
      return
    }
    readJson(req, res, (error?: { status?: number }) => {
      // Body-parser errors can carry the submitted body. Map only their status.
      if (!error) next()
      else if (error.status === 413) res.status(413).json({ error: 'payload_too_large' })
      else if (error.status === 415) res.status(415).json({ error: 'unsupported_media_type' })
      else res.status(400).json({ error: 'invalid_request' })
    })
  }

  function credentials(operation: 'register' | 'login'): RequestHandler {
    return async (req, res: CredentialResponse) => {
      const body: unknown = req.body
      if (!isObject(body) || Object.keys(body).length !== 2 || typeof body.username !== 'string' || typeof body.password !== 'string') {
        res.status(400).json({ error: 'invalid_request' })
        return
      }
      const username = normalizeAccountHandle(body.username)
      if (!username) {
        res.status(400).json({ error: 'invalid_username' })
        return
      }
      if (!isValidAccountPassword(body.password)) {
        res.status(400).json({ error: 'invalid_password' })
        return
      }
      const retryMs = limit(operation, clientIp(req), username)
      if (retryMs > 0) {
        res
          .set('Retry-After', String(Math.ceil(retryMs / 1000)))
          .status(429)
          .json({ error: 'rate_limited' })
        return
      }
      if (pendingCredentials >= maxCredentialOperations) {
        res.set('Retry-After', '1').status(503).json({ error: 'auth_busy' })
        return
      }

      pendingCredentials++
      try {
        if (operation === 'register') {
          const passwordHash = await passwords.hash(body.password)
          const created = await accounts.create({ normalizedHandle: username, passwordHash, accountId: randomUUID() as AccountId })
          if (created) res.status(201).json({ username })
          else res.status(409).json({ error: 'username_taken' })
          return
        }

        const account = await accounts.findCredentials(username)
        const matches = await passwords.verify(account?.passwordHash ?? passwords.dummyHash, body.password)
        if (!account || !matches) {
          res.status(401).json({ error: 'invalid_credentials' })
          return
        }
        const token = randomToken()
        const previous = security.sessionHash(req.get('Cookie'))
        await sessions.createAuthSession(account.accountId, hashSessionToken(token), sessionLifetimeMs, previous)
        if (previous) play?.service.revoke(previous)
        security.setSession(res, token)
        res.json({ account: { username } })
      } finally {
        pendingCredentials--
      }
    }
  }

  api.post('/register', requireMutation, requireJson, credentials('register'))
  api.post('/login', requireMutation, requireJson, credentials('login'))
  api.post('/logout', requireMutation, requireJson, async (req, res: Response<AuthError>) => {
    const body: unknown = req.body
    if (!isObject(body) || Object.keys(body).length !== 0) {
      res.status(400).json({ error: 'invalid_request' })
      return
    }
    const tokenHash = security.sessionHash(req.get('Cookie'))
    if (tokenHash) {
      await sessions.revokeAuthSession(tokenHash)
      play?.service.revoke(tokenHash)
    }
    security.clearSession(res)
    res.status(204).end()
  })

  if (play) {
    function characterRequest(handler: (req: Request, res: Response, owner: AccountId, authHash: string) => Promise<void>): RequestHandler {
      return async (req, res) => {
        const authHash = security.sessionHash(req.get('Cookie'))
        const owner = authHash && (await lookupAccount(req, authHash))
        if (!owner || !authHash) {
          res.status(401).json({ error: 'AUTH_REQUIRED' })
          return
        }
        await handler(req, res, owner.accountId, authHash)
      }
    }

    function stringField(body: unknown, key: string): string | undefined {
      if (isObject(body) && Object.keys(body).length === 1 && Object.hasOwn(body, key) && typeof body[key] === 'string') return body[key]
    }

    const isEpoch = (value: string | undefined): value is string =>
      value !== undefined && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)

    api.get(
      '/characters',
      requireRead,
      characterRequest(async (_req, res, owner) => {
        res.json({ characters: await play.service.list(owner), playEnabled: play.enabled })
      })
    )
    api.post(
      '/characters',
      requireMutation,
      requireJson,
      characterRequest(async (req, res, owner) => {
        const submitted = stringField(req.body, 'name')
        const normalized = submitted === undefined ? undefined : normalizeCharacterName(submitted)
        if (!normalized) {
          res.status(400).json({ error: submitted === undefined ? 'invalid_request' : 'INVALID_NAME' })
          return
        }
        const result = await play.service.create(owner, normalized.name, normalized.key)
        if (typeof result === 'string') res.status(409).json({ error: result })
        else res.status(201).json(result)
      })
    )
    api.post(
      '/characters/select',
      requireMutation,
      requireJson,
      characterRequest(async (req, res, owner, authHash) => {
        const id = stringField(req.body, 'characterId')
        if (!isWireId(id) || id.includes('\0') || /[\uD800-\uDFFF]/u.test(id)) {
          res.status(400).json({ error: 'invalid_request' })
          return
        }
        const result = play.enabled ? await play.service.select(owner, authHash, id as CharacterId) : 'PLAY_UNAVAILABLE'
        if (typeof result === 'string') {
          const status = { CHARACTER_NOT_FOUND: 404, SESSION_IN_USE: 409, AUTH_REQUIRED: 401, PLAY_UNAVAILABLE: 503 } as const
          res.status(result in status ? status[result as keyof typeof status] : 400).json({ error: result })
        } else res.json(result)
      })
    )
    api.post(
      '/play/end',
      requireMutation,
      requireJson,
      characterRequest(async (req, res, _owner, authHash) => {
        const epoch = stringField(req.body, 'sessionEpoch')
        if (!isEpoch(epoch)) {
          res.status(400).json({ error: 'invalid_request' })
          return
        }
        await play.service.end(authHash, epoch)
        res.status(204).end()
      })
    )
  }

  const handleError: ErrorRequestHandler = (_error, _req, res: Response<AuthError>, next) => {
    console.error('Viesma authentication request failed')
    if (res.headersSent) next(new Error('Viesma authentication response interrupted'))
    else res.status(503).json({ error: 'auth_unavailable' })
  }
  api.use(handleError)
  app.use(authApiPath, api)
  return { lookupAccount, requireMutation }
}
