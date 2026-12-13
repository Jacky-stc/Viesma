import process from 'node:process'
import { createPostgresDatabase } from './database.ts'
import { migratePostgres } from './migrate.ts'

const { POSTGRES_USER, POSTGRES_DB, POSTGRES_HOST, POSTGRES_PORT, POSTGRES_PASSWORD } = process.env
const port = Number(POSTGRES_PORT ?? 5432)
if (!POSTGRES_PASSWORD || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Set POSTGRES_PASSWORD and a valid POSTGRES_PORT for the migration target')
}

const { db, close } = createPostgresDatabase({
  host: POSTGRES_HOST ?? '127.0.0.1',
  port,
  user: POSTGRES_USER ?? 'viesma',
  database: POSTGRES_DB ?? 'viesma',
  password: POSTGRES_PASSWORD,
  connectionTimeoutMillis: 5000,
  max: 1,
})

try {
  await migratePostgres(db)
  process.stdout.write('PostgreSQL migrations are current.\n')
} finally {
  await close()
}
