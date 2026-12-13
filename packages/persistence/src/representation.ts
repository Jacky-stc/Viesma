import { isNonNegativeSafeInteger, type NonNegativeSafeInteger } from '@viesma/domain'
import { Buffer } from 'node:buffer'

export function isDatabaseText(value: string): boolean {
  return typeof value === 'string' && !value.includes('\0') && !/[\uD800-\uDFFF]/u.test(value)
}

export function isIdentifier(value: string, maxBytes: number): boolean {
  return isDatabaseText(value) && value.length > 0 && Buffer.byteLength(value, 'utf8') <= maxBytes
}

export function requireIdentifier(value: string, maxBytes: number): string {
  if (!isIdentifier(value, maxBytes)) throw new RangeError('Invalid PostgreSQL identifier value')
  return value
}

export function toBigint(value: number): bigint {
  if (!isNonNegativeSafeInteger(value)) throw new RangeError('Expected a non-negative safe integer')
  return BigInt(value)
}

export function fromBigint(value: bigint): NonNegativeSafeInteger {
  if (typeof value !== 'bigint' || value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('PostgreSQL integer is outside the domain safe-integer range')
  }
  return Number(value) as NonNegativeSafeInteger
}
