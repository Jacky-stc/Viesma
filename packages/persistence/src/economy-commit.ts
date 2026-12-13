import type { CharacterId } from '@viesma/domain'
import { sql } from 'drizzle-orm'
import { lockCharacter } from './characters.ts'
import { withPostgresClient, type Database, type Transaction } from './database.ts'

export class EconomyCommitUncertain extends Error {
  constructor(cause: unknown) {
    super('PostgreSQL did not confirm economy COMMIT', { cause })
  }
}

export function postgresErrorCode(error: unknown): string | undefined {
  while (error instanceof Error) {
    if ('code' in error && typeof error.code === 'string') return error.code
    error = error.cause
  }
}

export async function economyTransaction<T>(db: Database, operation: (tx: Transaction) => Promise<T>): Promise<T> {
  let committing = false
  try {
    return await withPostgresClient(db, (reader) =>
      reader.transaction(
        async (tx) => {
          await tx.execute(sql`set local lock_timeout = '250ms'`)
          const result = await operation(tx)
          committing = true
          return result
        },
        { isolationLevel: 'read committed' }
      )
    )
  } catch (error) {
    const code = postgresErrorCode(error)
    if (committing && !/^(?:23|40|55|57014)/.test(code ?? '')) throw new EconomyCommitUncertain(error)
    throw error
  }
}

export async function recoverEconomyReceipt<T>(
  db: Database,
  ids: readonly CharacterId[],
  find: (reader: Database | Transaction) => Promise<T | undefined>
): Promise<T | undefined> {
  const committed = await find(db)
  if (committed !== undefined) return committed
  // An empty death has no owner rows to fence. Keep it unresolved if the receipt is absent.
  if (!ids.length) throw new EconomyCommitUncertain(undefined)
  return economyTransaction(db, async (tx) => {
    for (const id of [...new Set(ids)].sort()) await lockCharacter(tx, id)
    // A fresh READ COMMITTED statement observes the original writer after the lock is acquired.
    return find(tx)
  })
}
