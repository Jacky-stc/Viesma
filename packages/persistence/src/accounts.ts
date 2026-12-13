import type { AccountId, AccountRepository } from '@viesma/domain'
import { eq } from 'drizzle-orm'
import type { Database } from './database.ts'
import { accounts } from './schema.ts'

export function createPostgresAccountRepository(db: Database): AccountRepository {
  return {
    async create({ accountId, normalizedHandle, passwordHash }) {
      const rows = await db
        .insert(accounts)
        .values({ id: accountId, normalizedHandle, passwordHash })
        .onConflictDoNothing({ target: accounts.normalizedHandle })
        .returning({ id: accounts.id })
      return rows.length === 1
    },
    async findCredentials(normalizedHandle) {
      const [row] = await db
        .select({ accountId: accounts.id, passwordHash: accounts.passwordHash })
        .from(accounts)
        .where(eq(accounts.normalizedHandle, normalizedHandle))
      return row && { accountId: row.accountId as AccountId, normalizedHandle, passwordHash: row.passwordHash }
    },
  }
}
