import type { AccountId, AuthSessionRepository, CharacterId, SessionEpoch, SessionRepository } from '@viesma/domain'
import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import { withPostgresClient, type Database, type Transaction } from './database.ts'
import { accounts, authSessions, characters, playSessions } from './schema.ts'

export interface PlayLease {
  readonly accountId: AccountId
  readonly characterId: CharacterId
  readonly sessionEpoch: SessionEpoch
  readonly bootId: string
  readonly connectionEpoch: string
}

export function createPostgresPlayLeaseRepository(db: Database) {
  // Guard BEGIN as well as COMMIT when a transport fails during lease changes.
  const transaction = <T>(run: (tx: Transaction) => Promise<T>) => withPostgresClient(db, (client) => client.transaction(run))
  const lockAccount = (tx: Transaction, accountId: AccountId) =>
    tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, accountId)).for('update')
  const identity = (lease: PlayLease) =>
    and(
      eq(playSessions.accountId, lease.accountId),
      eq(playSessions.characterId, lease.characterId),
      eq(playSessions.sessionEpoch, lease.sessionEpoch),
      eq(playSessions.bootId, lease.bootId),
      ne(playSessions.status, 'CLOSED')
    )
  return {
    async acquire(lease: PlayLease) {
      return transaction(async (tx) => {
        const [owner] = await lockAccount(tx, lease.accountId)
        if (!owner) return 'CHARACTER_NOT_FOUND'
        const [character] = await tx
          .select({ id: characters.id })
          .from(characters)
          .where(and(eq(characters.id, lease.characterId), eq(characters.accountId, lease.accountId)))
        if (!character) return 'CHARACTER_NOT_FOUND'
        const inserted = await tx
          .insert(playSessions)
          .values({ ...lease, status: 'ACTIVE' })
          .onConflictDoNothing()
          .returning()
        return inserted.length ? 'ACQUIRED' : 'SESSION_IN_USE'
      })
    },
    async isLive(lease: PlayLease, graceEpoch?: string) {
      const [row] = await db
        .select({ epoch: playSessions.sessionEpoch })
        .from(playSessions)
        .where(
          and(
            identity(lease),
            graceEpoch === undefined ? undefined : and(eq(playSessions.status, 'GRACE'), eq(playSessions.connectionEpoch, graceEpoch))
          )
        )
      return Boolean(row)
    },
    async update(lease: PlayLease, status: 'ACTIVE' | 'GRACE', connectionEpoch: string) {
      const result = await db.update(playSessions).set({ status, connectionEpoch }).where(identity(lease)).returning()
      return result.length === 1
    },
    async close(lease: PlayLease, connectionEpoch: string) {
      await transaction(async (tx) => {
        // Serialize with lease acquisition even if its COMMIT acknowledgment was lost.
        await lockAccount(tx, lease.accountId)
        await tx.update(playSessions).set({ status: 'CLOSED', connectionEpoch }).where(identity(lease))
      })
    },
    async closePreviousBoots(bootId: string) {
      await db
        .update(playSessions)
        .set({ status: 'CLOSED' })
        .where(and(ne(playSessions.bootId, bootId), ne(playSessions.status, 'CLOSED')))
    },
  }
}

async function revoke(db: Database | Transaction, tokenHash: string) {
  await db
    .update(authSessions)
    .set({ revokedAt: sql`clock_timestamp()` })
    .where(and(eq(authSessions.tokenHash, tokenHash), isNull(authSessions.revokedAt)))
}

export function createPostgresSessionRepository(db: Database) {
  async function findAuthSessionDetails(tokenHash: string) {
    const [row] = await db
      .select({ accountId: accounts.id, normalizedHandle: accounts.normalizedHandle, expiresAt: authSessions.expiresAt })
      .from(authSessions)
      .innerJoin(accounts, eq(accounts.id, authSessions.accountId))
      .where(and(eq(authSessions.tokenHash, tokenHash), isNull(authSessions.revokedAt), sql`${authSessions.expiresAt} > clock_timestamp()`))
    return row && { ...row, accountId: row.accountId as AccountId }
  }
  return {
    findAuthSessionDetails,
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
      const session = await findAuthSessionDetails(tokenHash)
      return session && { accountId: session.accountId, normalizedHandle: session.normalizedHandle }
    },
    async revokeAuthSession(tokenHash) {
      await revoke(db, tokenHash)
    },
  } satisfies SessionRepository & AuthSessionRepository & { findAuthSessionDetails: typeof findAuthSessionDetails }
}
