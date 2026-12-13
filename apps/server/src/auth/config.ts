export interface AuthConfig {
  readonly origin: string
  readonly secureCookies: boolean
  readonly trustLoopbackProxy: boolean
}

export function readAuthConfig(env: NodeJS.ProcessEnv): AuthConfig | undefined {
  const production = env.NODE_ENV === 'production'
  const origin = env.VIESMA_AUTH_ORIGIN
  if (!origin && !production && !env.VIESMA_AUTH_LOOPBACK_HTTP && !env.VIESMA_AUTH_TRUST_LOOPBACK_PROXY) return undefined

  const parsed = URL.parse(origin ?? '')
  if (!parsed || parsed.origin !== origin) throw new Error('Set VIESMA_AUTH_ORIGIN to the exact browser origin')

  const secureCookies = parsed.protocol === 'https:'
  const loopbackHttp =
    parsed.protocol === 'http:' &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) &&
    !production &&
    env.VIESMA_AUTH_LOOPBACK_HTTP === '1'
  if (!secureCookies && !loopbackHttp) throw new Error('VIESMA_AUTH_ORIGIN must use HTTPS unless loopback HTTP is enabled for development')

  return { origin, secureCookies, trustLoopbackProxy: env.VIESMA_AUTH_TRUST_LOOPBACK_PROXY === '1' }
}
