import react from '@vitejs/plugin-react'
import { existsSync, readFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { parseEnv } from 'node:util'
import { defineConfig, type Connect, type Plugin } from 'vite'
import { viesmaAssets } from './tools/vite-assets.ts'

const workspaceRoot = fileURLToPath(new URL('../../', import.meta.url)).replaceAll('\\', '/')
const serverPackages =
  /(?:^|\/node_modules\/)(?:@colyseus\/(?:core|ws-transport)|@node-rs\/argon2(?:-[^/]+)?|colyseus|express|drizzle-(?:orm|kit)|pg)(?:\/|$)/
const serverWorkspacePaths = /^(?:apps\/server|packages\/persistence)(?:\/|$)/
const serverWorkspacePackages = /^@viesma\/(?:server|persistence)(?:\/|$)/
const loopbackHosts = ['127.0.0.1', 'localhost', '[::1]']

function localAccountOrigin(origin: URL): Plugin {
  const aliases = new Set(loopbackHosts.map((host) => (origin.port ? `${host}:${origin.port}` : host)))
  aliases.delete(origin.host)

  const redirect: Connect.NextHandleFunction = (req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !aliases.has(req.headers.host?.toLowerCase() ?? '')) return next()
    const destination = URL.parse(req.url ?? '', origin.href)
    if (!destination || destination.origin !== origin.origin || !['/', '/account', '/account/'].includes(destination.pathname))
      return next()

    res.writeHead(307, { Location: destination.href, 'Cache-Control': 'no-store' })
    res.end()
  }

  return {
    name: 'viesma-local-account-origin',
    configureServer(server) {
      server.middlewares.use(redirect)
    },
    configurePreviewServer(server) {
      server.middlewares.use(redirect)
    },
  }
}

export default defineConfig(() => {
  const envFile = new URL('../../.env', import.meta.url)
  const fileEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {}
  const target = `http://127.0.0.1:${Number(process.env.VIESMA_SERVER_PORT ?? fileEnv.VIESMA_SERVER_PORT ?? 2567)}`
  const proxy = {
    '/api/auth': { target },
    '/multiplayer': { target, ws: true, rewrite: (path: string) => path.slice('/multiplayer'.length) },
  }
  const origin = URL.parse(process.env.VIESMA_AUTH_ORIGIN ?? fileEnv.VIESMA_AUTH_ORIGIN ?? '')
  const loopback = origin?.protocol === 'http:' && loopbackHosts.includes(origin.hostname)

  return {
    ...(loopback && {
      // Authenticated dev servers on different origins must not replace each other's optimized dependencies.
      cacheDir: `node_modules/.vite-auth-${origin.hostname.replace(/[^\w.-]/g, '_')}-${origin.port || '80'}`,
    }),
    server: {
      proxy,
      host: loopback ? origin.hostname.replace(/^\[|\]$/g, '') : '127.0.0.1',
      ...(loopback && { port: Number(origin.port || 80), strictPort: true }),
    },
    preview: { proxy },
    plugins: [
      ...(loopback ? [localAccountOrigin(origin)] : []),
      viesmaAssets(),
      react(),
      {
        name: 'viesma-client-bundle-boundary',
        apply: 'build',
        generateBundle(_options, bundle) {
          for (const output of Object.values(bundle)) {
            if (output.type !== 'chunk') continue

            const moduleIds = [...output.moduleIds, ...output.imports, ...output.dynamicImports]
            for (const id of moduleIds) {
              const normalizedId = id.replaceAll('\\', '/')
              const isServerWorkspacePath =
                normalizedId.startsWith(workspaceRoot) && serverWorkspacePaths.test(normalizedId.slice(workspaceRoot.length))
              if (
                serverPackages.test(normalizedId) ||
                isServerWorkspacePath ||
                serverWorkspacePackages.test(normalizedId) ||
                normalizedId.includes('__vite-browser-external')
              ) {
                this.error(`Server-only module in ${output.fileName}: ${id}`)
              }
            }
          }
        },
      },
    ],
  }
})
