import { ticksPerSecond } from '@viesma/domain'
import { initialBalanceVersion } from './initial-physics.js'
import { id, integer, record } from './validation.js'

export function loadMonsterAiBalance(input: unknown) {
  const path = 'monsterAi'
  const data = record(input, path, [
    'balanceVersion',
    'targetScanTicks',
    'hitStunMs',
    'knockbackDurationMs',
    'knockbackDistance',
    'windupTicks',
    'activeTicks',
    'recoveryTicks',
    'cooldownTicks',
    'corpseTicks',
    'respawnWaitTicks',
  ])
  const hitStunMs = integer(data.hitStunMs, path + '.hitStunMs', 1)
  const knockbackDurationMs = integer(data.knockbackDurationMs, path + '.knockbackDurationMs', 1)
  const windupTicks = integer(data.windupTicks, `${path}.windupTicks`, 1)
  const activeTicks = integer(data.activeTicks, `${path}.activeTicks`, 1)
  const recoveryTicks = integer(data.recoveryTicks, `${path}.recoveryTicks`, 1)
  return Object.freeze({
    balanceVersion: id(data.balanceVersion, `${path}.balanceVersion`),
    targetScanTicks: integer(data.targetScanTicks, `${path}.targetScanTicks`, 1),
    hitStunMs,
    knockbackDurationMs,
    hitStunTicks: Math.ceil((hitStunMs * ticksPerSecond) / 1000),
    knockbackTicks: Math.ceil((knockbackDurationMs * ticksPerSecond) / 1000),
    knockbackDistance: integer(data.knockbackDistance, path + '.knockbackDistance', 1),
    windupTicks,
    activeTicks,
    recoveryTicks,
    cooldownTicks: integer(data.cooldownTicks, `${path}.cooldownTicks`, windupTicks + activeTicks + recoveryTicks),
    corpseTicks: integer(data.corpseTicks, `${path}.corpseTicks`, 1),
    respawnWaitTicks: integer(data.respawnWaitTicks, `${path}.respawnWaitTicks`, 1),
  })
}

export const initialMonsterAiBalance = loadMonsterAiBalance({
  balanceVersion: initialBalanceVersion,
  targetScanTicks: 6,
  hitStunMs: 300,
  knockbackDurationMs: 300,
  knockbackDistance: 24,
  windupTicks: 9,
  activeTicks: 1,
  recoveryTicks: 8,
  cooldownTicks: 30,
  corpseTicks: 30,
  respawnWaitTicks: 300,
})
