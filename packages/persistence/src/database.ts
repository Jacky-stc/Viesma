import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import pg, { type PoolConfig } from 'pg'

export function readPostgresConfig(env: NodeJS.ProcessEnv): PoolConfig {
  const { POSTGRES_USER, POSTGRES_DB, POSTGRES_HOST, POSTGRES_PORT, POSTGRES_PASSWORD } = env
  const port = Number(POSTGRES_PORT ?? 5432)
  if (!POSTGRES_PASSWORD || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Set POSTGRES_PASSWORD and a valid POSTGRES_PORT for PostgreSQL')
  }
  return {
    host: POSTGRES_HOST ?? '127.0.0.1',
    port,
    user: POSTGRES_USER ?? 'viesma',
    database: POSTGRES_DB ?? 'viesma',
    password: POSTGRES_PASSWORD,
    connectionTimeoutMillis: 5000,
  }
}

export function createPostgresDatabase(config: PoolConfig) {
  const pool = new pg.Pool(config)
  const reportActiveFailure = () => console.error('Viesma PostgreSQL checked-out connection failed')
  pool.on('acquire', (client) => client.on('error', reportActiveFailure))
  pool.on('release', (_error, client) => client.off('error', reportActiveFailure))
  pool.on('error', () => console.error('Viesma PostgreSQL idle connection failed'))
  return { db: drizzle(pool), close: () => pool.end() }
}

export type Database = NodePgDatabase & { readonly $client: pg.Pool }
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]

export async function withPostgresClient<T>(db: Database, run: (reader: NodePgDatabase) => Promise<T>): Promise<T> {
  const client = await db.$client.connect()
  let clean = false
  try {
    const result = await run(drizzle(client))
    clean = true
    return result
  } finally {
    // Keep BEGIN failures and unacknowledged rollbacks out of the idle pool.
    client.release(!clean)
  }
}
