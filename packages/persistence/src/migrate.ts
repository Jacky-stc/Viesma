import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { fileURLToPath } from 'node:url'
import type { Database } from './database.ts'

export const migrationsFolder = fileURLToPath(new URL('../migrations/', import.meta.url))

// The deployment invokes this once, independently of gameplay and room startup.
export function migratePostgres(db: Database): Promise<void> {
  return migrate(db, { migrationsFolder })
}
