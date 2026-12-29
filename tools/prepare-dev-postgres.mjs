import { spawn, spawnSync } from 'node:child_process'
import console from 'node:console'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath, URL } from 'node:url'
import { readAuthConfig } from '../apps/server/src/auth/config.ts'

const root = fileURLToPath(new URL('../', import.meta.url))

function linuxEngineReady(context) {
  // Checking the server version avoids collecting the full engine status report.
  const result = spawnSync('docker', [...context, 'version', '--format', '{{.Server.Os}}'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 12_000,
    windowsHide: true,
  })
  if (result.error?.code === 'ENOENT') throw new Error('Docker CLI is unavailable. Install Docker Desktop or add Docker to PATH.')
  return result.status === 0 && result.stdout.trim() === 'linux'
}

async function dockerContext() {
  if (linuxEngineReady([])) return []
  if (process.platform !== 'win32' || process.env.DOCKER_HOST || process.env.DOCKER_CONTEXT) {
    throw new Error('Docker is unavailable. Start the Linux container engine and run pnpm run dev again.')
  }

  const desktopContext = ['--context', 'desktop-linux']
  if (linuxEngineReady(desktopContext)) return desktopContext

  const desktop = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Docker', 'Docker', 'Docker Desktop.exe')
  if (!existsSync(desktop)) throw new Error('Start Docker Desktop with Linux containers to use the local PostgreSQL service.')

  console.info('[dev] Starting Docker Desktop and waiting for its Linux engine…')
  const launcher = spawn(desktop, [], { detached: true, stdio: 'ignore', windowsHide: true })
  // The engine probe also reports startup failures after the launcher exits.
  launcher.on('error', (error) => console.error('[dev] Docker Desktop:', error.message))
  launcher.unref()

  const deadline = Date.now() + 120_000
  while (Date.now() < deadline) {
    if (linuxEngineReady(desktopContext)) return desktopContext
    if (linuxEngineReady([])) return []
    await setTimeout(2_000)
  }
  throw new Error('Docker Desktop Linux engine is still unavailable. Check Docker Desktop or run docker --context desktop-linux version.')
}

function run(command, args, failure) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(failure)
}

try {
  // An explicit PostgreSQL host denotes a database managed outside this dev command.
  if (process.env.NODE_ENV !== 'production' && readAuthConfig(process.env) && !process.env.POSTGRES_HOST) {
    switch (process.argv[2]) {
      case 'start': {
        const { readPostgresConfig } = await import('../packages/persistence/src/database.ts')
        readPostgresConfig(process.env)
        const context = await dockerContext()
        console.info('[dev] Waiting for PostgreSQL…')
        run(
          'docker',
          [...context, 'compose', 'up', '--detach', '--wait', '--wait-timeout', '90', 'postgres'],
          'PostgreSQL did not become ready. Check the Compose postgres service before starting the game.'
        )
        break
      }
      case 'migrate':
        run(process.execPath, ['packages/persistence/dist/migrate-cli.js'], 'PostgreSQL migration failed.')
        break
      default:
        throw new Error('Expected start or migrate.')
    }
  }
} catch (error) {
  console.error('[dev]', error.message)
  process.exitCode = 1
}
