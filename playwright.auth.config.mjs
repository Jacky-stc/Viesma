import { defineConfig, devices } from '@playwright/test'
import process from 'node:process'

const { VIESMA_AUTH_ORIGIN: baseURL, VIESMA_AUTH_CLIENT_PORT: clientPort, VIESMA_SERVER_PORT: serverPort } = process.env
if (!baseURL || !clientPort || !serverPort) throw new Error('Run pnpm run test:auth:browser using the isolated PostgreSQL runner')
const hardware = process.env.VIESMA_SMOKE_HARDWARE === '1'

export default defineConfig({
  testDir: './tests/auth',
  outputDir: './node_modules/.cache/playwright/auth',
  workers: 1,
  use: {
    browserName: 'chromium',
    baseURL,
    ...(hardware && { channel: 'chromium' }),
    launchOptions: {
      args: hardware ? ['--enable-gpu', '--use-angle=d3d11', '--disable-software-rasterizer'] : ['--enable-unsafe-swiftshader'],
    },
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 720 } } },
    { name: 'landscape mobile', use: devices['Pixel 7 landscape'] },
  ],
  webServer: [
    { command: `pnpm --filter @viesma/client run preview --port ${clientPort}`, url: baseURL },
    ...(process.env.VIESMA_RECOVERY_BROWSER === '1' || process.env.VIESMA_NETWORK_BROWSER === '1'
      ? []
      : [{ command: 'pnpm --filter @viesma/server run start', url: `http://127.0.0.1:${serverPort}/__healthcheck` }]),
  ],
})
