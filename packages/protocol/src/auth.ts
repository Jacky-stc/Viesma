export const authApiPath = '/api/auth'
export const csrfHeader = 'X-CSRF-Token'

export interface AccountView {
  readonly username: string
}

export interface AuthSessionView {
  readonly account: AccountView | null
}

export interface CsrfView {
  readonly csrfToken: string
}

export interface AccountInput {
  readonly username: string
  readonly password: string
}

export interface AuthError {
  readonly error:
    | 'invalid_request'
    | 'invalid_username'
    | 'invalid_password'
    | 'username_taken'
    | 'invalid_credentials'
    | 'forbidden'
    | 'unsupported_media_type'
    | 'payload_too_large'
    | 'rate_limited'
    | 'auth_busy'
    | 'auth_unavailable'
}

export function normalizeAccountHandle(username: string): string | undefined {
  if (username.length < 3 || username.length > 24 || /[^a-zA-Z0-9_]/.test(username)) return undefined
  return username.toLowerCase()
}

export function isValidAccountPassword(password: string): boolean {
  if (/[\uD800-\uDFFF]/u.test(password)) return false
  const codePoints = [...password].length
  return codePoints >= 12 && codePoints <= 128
}
