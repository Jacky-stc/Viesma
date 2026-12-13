import { hash, verify, type Options } from '@node-rs/argon2'
import { randomBytes } from 'node:crypto'

const parameters = {
  algorithm: 2, // Algorithm.Argon2id
  version: 1, // Version.V0x13
  memoryCost: 32768,
  timeCost: 3,
  parallelism: 1,
} satisfies Options

export interface PasswordHasher {
  readonly dummyHash: string
  hash(password: string): Promise<string>
  verify(encoded: string, password: string): Promise<boolean>
}

export async function createPasswordHasher(): Promise<PasswordHasher> {
  const dummyHash = await hash(randomBytes(32), parameters)
  return { dummyHash, hash: (password) => hash(password, parameters), verify }
}
