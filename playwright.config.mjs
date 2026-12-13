import { defineConfig } from '@playwright/test'
import process from 'node:process'

const clientUrl = 'http://127.0.0.1:4173'
const healthUrl = `http://127.0.0.1:${Number(process.env.VIESMA_SERVER_PORT ?? 2567)}/__healthcheck`
const hardware = process.env.VIESMA_SMOKE_HARDWARE === '1'

export default defineConfig({
  testDir: './tests/smoke',
  outputDir: './node_modules/.cache/playwright',
  use: {
    browserName: 'chromium',
    baseURL: clientUrl,
    ...(hardware && { channel: 'chromium' }),
    launchOptions: {
      args: hardware ? ['--enable-gpu', '--use-angle=d3d11', '--disable-software-rasterizer'] : ['--enable-unsafe-swiftshader'],
    },
  },
  webServer: [
    { command: 'pnpm --filter @viesma/client run preview', url: clientUrl },
    { command: 'pnpm --filter @viesma/server run start', url: healthUrl, env: { VIESMA_DEV_GUEST: '1' } },
  ],
})
