import process from 'node:process'
import { createPostgresDatabase, readPostgresConfig } from './database.ts'
import { migratePostgres } from './migrate.ts'

const { db, close } = createPostgresDatabase({ ...readPostgresConfig(process.env), max: 1 })

try {
  await migratePostgres(db)
  process.stdout.write('PostgreSQL migrations are current.\n')
} finally {
  await close()
}
