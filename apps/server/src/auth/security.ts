import { csrfHeader, type CsrfView } from '@viesma/protocol'
import type { CookieOptions, Request, Response } from 'express'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { AuthConfig } from './config.ts'

export const sessionLifetimeMs = 24 * 60 * 60 * 1000
export const randomToken = () => randomBytes(32).toString('base64url')
export const hashSessionToken = (token: string) => createHash('sha256').update(token).digest('hex')

function isToken(value: string | undefined): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value) && Buffer.from(value, 'base64url').toString('base64url') === value
}

function readCookie(header: string | undefined | null, name: string): string | undefined {
  const values = (header ?? '')
    .split(';')
    .map((part) => part.trimStart())
    .filter((part) => part.startsWith(`${name}=`))
  const value = values.length === 1 ? values[0]?.slice(name.length + 1) : undefined
  return isToken(value) ? value : undefined
}

export function createAuthSecurity({ origin, secureCookies }: AuthConfig) {
  const cookie: CookieOptions = { httpOnly: true, secure: secureCookies, sameSite: 'lax', path: '/' }
  const prefix = secureCookies ? '__Host-' : ''
  const sessionCookie = `${prefix}viesma-session`
  const csrfCookie = `${prefix}viesma-csrf`
  const csrfKey = randomBytes(32)

  function signature(nonce: string, req: Request) {
    const token = readCookie(req.get('Cookie'), sessionCookie)
    return createHmac('sha256', csrfKey)
      .update(JSON.stringify([nonce, token ? hashSessionToken(token) : null]))
      .digest('base64url')
  }

  return {
    sessionHash(cookieHeader: string | undefined | null) {
      const token = readCookie(cookieHeader, sessionCookie)
      return token && hashSessionToken(token)
    },
    setSession(res: Response, token: string) {
      res.cookie(sessionCookie, token, { ...cookie, maxAge: sessionLifetimeMs })
    },
    clearSession(res: Response) {
      res.clearCookie(sessionCookie, cookie)
      res.clearCookie(csrfCookie, cookie)
    },
    verifyRead(req: Request) {
      const source = req.get('Origin')
      const site = req.get('Sec-Fetch-Site')
      return (source === undefined || source === origin) && site !== 'cross-site' && site !== 'same-site'
    },
    issueCsrf(req: Request, res: Response<CsrfView>) {
      const existing = readCookie(req.get('Cookie'), csrfCookie)
      const nonce = existing ?? randomToken()
      if (!existing) res.cookie(csrfCookie, nonce, { ...cookie, maxAge: sessionLifetimeMs })
      res.json({ csrfToken: signature(nonce, req) })
    },
    mutationFailure(req: Request): 'origin' | 'csrf-cookie' | 'csrf-token' | undefined {
      if (req.get('Origin') !== origin) return 'origin'
      const nonce = readCookie(req.get('Cookie'), csrfCookie)
      if (!nonce) return 'csrf-cookie'
      const submitted = req.get(csrfHeader)
      if (!isToken(submitted) || !timingSafeEqual(Buffer.from(submitted), Buffer.from(signature(nonce, req)))) return 'csrf-token'
    },
  }
}
