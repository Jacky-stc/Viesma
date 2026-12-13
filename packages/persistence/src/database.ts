import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import pg, { type PoolConfig } from 'pg'

export function createPostgresDatabase(config: PoolConfig) {
  const pool = new pg.Pool(config)
  return { db: drizzle(pool), close: () => pool.end() }
}

export type Database = NodePgDatabase
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]
