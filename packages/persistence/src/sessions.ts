import type { AccountId, AuthSessionRepository, CharacterId, SessionEpoch, SessionRepository } from '@viesma/domain'
import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import type { Database, Transaction } from './database.ts'
import { accounts, authSessions, playSessions } from './schema.ts'

async function revoke(db: Database | Transaction, tokenHash: string) {
  await db
    .update(authSessions)
    .set({ revokedAt: sql`clock_timestamp()` })
    .where(and(eq(authSessions.tokenHash, tokenHash), isNull(authSessions.revokedAt)))
}

export function createPostgresSessionRepository(db: Database): SessionRepository & AuthSessionRepository {
  return {
    async findActivePlaySession(accountId) {
      const [row] = await db
        .select()
        .from(playSessions)
        .where(and(eq(playSessions.accountId, accountId), ne(playSessions.status, 'CLOSED')))
      return (
        row && {
          accountId: row.accountId as AccountId,
          characterId: row.characterId as CharacterId,
          sessionEpoch: row.sessionEpoch as SessionEpoch,
        }
      )
    },
    async createAuthSession(accountId, tokenHash, lifetimeMilliseconds, previousTokenHash) {
      await db.transaction(async (tx) => {
        if (previousTokenHash) await revoke(tx, previousTokenHash)
        await tx.insert(authSessions).values({
          accountId,
          tokenHash,
          expiresAt: sql`clock_timestamp() + ${lifetimeMilliseconds} * interval '1 millisecond'`,
        })
      })
    },
    async findAuthSession(tokenHash) {
      const [row] = await db
        .select({ accountId: accounts.id, normalizedHandle: accounts.normalizedHandle })
        .from(authSessions)
        .innerJoin(accounts, eq(accounts.id, authSessions.accountId))
        .where(
          and(eq(authSessions.tokenHash, tokenHash), isNull(authSessions.revokedAt), sql`${authSessions.expiresAt} > clock_timestamp()`)
        )
      return row && { accountId: row.accountId as AccountId, normalizedHandle: row.normalizedHandle }
    },
    async revokeAuthSession(tokenHash) {
      await revoke(db, tokenHash)
    },
  }
}
