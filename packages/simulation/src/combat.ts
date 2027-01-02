import {
  toSimulationTick,
  type AttackId,
  type CharacterId,
  type EncounterId,
  type MapInstanceId,
  type MonsterId,
  type PlayerAttackKind,
  type SimulationTick,
} from '@viesma/domain'
import {
  initialPlayerAttackBalance as basicAttack,
  initialFireBurstBalance as fireBurst,
  initialMonsterAiBalance,
  maxBasisPoints,
  type PlayerCombatStats,
} from '@viesma/game-data'
import type { SolidObstructionTest } from '@viesma/physics'
import { applyEncounterHit, type EncounterHitContext, type MonsterDeathClaimedEvent } from './encounter-rewards.js'
import { monsterCanReach } from './monster-ai.js'
import { monsterHitbox, type SimulationMonster } from './monster.js'
import type { PlayerInputCommand } from './movement-input.js'
import { applyPlayerVitalEffects, enterPlayerDeath, playerHurtAction, type PlayerLifecycleEvent } from './player-lifecycle.js'
import { playerCenter, playerFeet, type SimulationPlayer } from './player.js'
import type { RandomSource } from './random.js'

export interface CombatStepContext extends Pick<EncounterHitContext, 'participant' | 'balanceVersion'> {
  readonly playerStats: PlayerCombatStats | ((characterId: CharacterId) => PlayerCombatStats)
  readonly isObstructed: SolidObstructionTest
  readonly admitAttacks?: boolean
}

interface DamageEventFields {
  readonly tick: SimulationTick
  readonly characterId: CharacterId
  readonly monsterId: MonsterId
  readonly encounterId: EncounterId
  readonly damage: number
  readonly effectiveDamage: number
}

export type MonsterDamageEvent = DamageEventFields & {
  readonly kind: 'monsterDamaged'
  readonly mapInstanceId: MapInstanceId
  readonly attackId: AttackId
  readonly attackKind: PlayerAttackKind
  readonly critical: boolean
  readonly lethal: boolean
}

export type CombatDamageEvent =
  MonsterDamageEvent | (DamageEventFields & { readonly kind: 'playerDamaged'; readonly attackStartedTick: SimulationTick })

type CombatEvent = CombatDamageEvent | PlayerLifecycleEvent | MonsterDeathClaimedEvent

export function requestedPlayerAttack(
  player: SimulationPlayer,
  input: PlayerInputCommand,
  tick: SimulationTick
): PlayerAttackKind | undefined {
  const { lastAttackStartedTick, lastHurtTick, action, movement, physics, vitals } = player
  if (
    (!input.attackPressed && !input.fireBurstPressed) ||
    (movement.lastProcessedInputSeq !== null && input.seq <= movement.lastProcessedInputSeq) ||
    action.kind === 'attack' ||
    action.kind === 'death' ||
    physics.inVoid ||
    vitals.hp <= 0
  )
    return

  // A frame carrying both edges keeps the existing melee request.
  const attackKind = input.attackPressed ? 'melee' : fireBurst.id
  const { cooldownTicks } = attackKind === 'melee' ? basicAttack : fireBurst
  if (lastAttackStartedTick !== null && tick - lastAttackStartedTick < cooldownTicks) return
  if (attackKind === fireBurst.id && (action.kind === 'hurt' || lastHurtTick === tick || vitals.mp < fireBurst.mpCost)) return
  return attackKind
}

export function playerAttackEnded(player: SimulationPlayer, tick: SimulationTick): boolean {
  const swing = player.action.kind === 'attack' ? player.action.swing : undefined
  if (!swing) return false
  const { windupTicks, activeTicks, recoveryTicks } = swing.attackKind === fireBurst.id ? fireBurst : basicAttack
  return tick - swing.acceptedTick >= windupTicks + activeTicks + recoveryTicks
}

function resolvePlayerHits(
  monsters: SimulationMonster[],
  encounter: EncounterHitContext,
  context: CombatStepContext,
  rng: RandomSource,
  events: CombatEvent[]
): void {
  const { players, tick, mapInstanceId } = encounter
  const swings = players.flatMap((player) => {
    const { action, vitals } = player
    if (vitals.hp <= 0 || action.kind !== 'attack' || !action.swing) return []
    const balance = action.swing.attackKind === fireBurst.id ? fireBurst : basicAttack
    if (tick - action.swing.acceptedTick !== balance.windupTicks) return []
    return [{ player, swing: action.swing, facing: action.facing, balance }]
  })
  swings.sort(
    (a, b) =>
      a.swing.acceptedTick - b.swing.acceptedTick ||
      (a.player.characterId < b.player.characterId ? -1 : Number(a.player.characterId > b.player.characterId)) ||
      a.swing.inputSeq - b.swing.inputSeq
  )

  const resolved = new Set<AttackId>()
  const { playerStats } = context
  for (const { player, swing, facing, balance } of swings) {
    if (resolved.has(swing.attackId)) continue
    resolved.add(swing.attackId)

    const { attackPower, criticalChanceBps } = typeof playerStats === 'function' ? playerStats(player.characterId) : playerStats
    const center = playerCenter(player)
    const fire = swing.attackKind === fireBurst.id
    const candidates = fire
      ? [...monsters.entries()]
          .map(([index, monster]) => {
            const target = monsterHitbox(monster.position, monster.spawn.visualId)
            return { index, distance: (target.x - center.x) ** 2 + (target.y - center.y) ** 2 }
          })
          // The encounter already orders monsters by identity.
          .sort((a, b) => a.distance - b.distance || a.index - b.index)
          .map(({ index }) => index)
      : monsters.keys()
    let hitCount = 0
    for (const index of candidates) {
      const monster = monsters[index]
      if (!monster) continue
      if (
        monster.hp <= 0 ||
        monster.behavior.kind === 'return' ||
        monster.behavior.kind === 'spawning' ||
        monster.ledger?.attackIds.has(swing.attackId) ||
        (monster.encounterResetTick !== null && swing.acceptedTick <= monster.encounterResetTick)
      )
        continue
      const target = monsterHitbox(monster.position, monster.spawn.visualId)
      const forward = (target.x - center.x) * (facing === 'right' ? 1 : -1)
      if (
        forward < -target.halfWidth ||
        forward > balance.reachWorldUnits + target.halfWidth ||
        Math.abs(target.y - center.y) > balance.heightWorldUnits / 2 + target.halfHeight
      )
        continue
      if (context.isObstructed(center, target)) continue

      const rawDamage = Math.max(1, attackPower + (fire ? fireBurst.baseDamage : 0) - monster.spawn.defense)
      const critical = Math.floor(rng.nextUnit() * maxBasisPoints) < criticalChanceBps
      const damage = critical ? Math.floor((rawDamage * basicAttack.criticalMultiplierPercent) / 100) : rawDamage
      const effectiveDamage = Math.min(damage, monster.hp)
      const hit: MonsterDamageEvent = {
        kind: 'monsterDamaged',
        tick,
        mapInstanceId,
        attackId: swing.attackId,
        attackKind: swing.attackKind,
        characterId: player.characterId,
        monsterId: monster.monsterId,
        encounterId: monster.encounterId,
        damage,
        effectiveDamage,
        critical,
        lethal: effectiveDamage === monster.hp,
      }
      const applied = applyEncounterHit(monster, hit, encounter)
      if (!applied) continue
      monsters[index] = hit.lethal ? applied.monster : applyMonsterHitstun(applied.monster, tick, player, facing)
      events.push(hit)
      if (applied.intent) events.push({ kind: 'monsterDeathClaimed', intent: applied.intent })
      if (++hitCount === balance.maxTargets) break
    }
  }
}

function applyMonsterHitstun(
  monster: SimulationMonster,
  tick: SimulationTick,
  player: SimulationPlayer,
  facing: SimulationMonster['facing']
): SimulationMonster {
  const { behavior } = monster
  const current = behavior.kind === 'chase' || behavior.kind === 'attack' ? behavior.aggro.target : null
  const target = current ?? { characterId: player.characterId, lifeStartedTick: player.lifeStartedTick }
  const dx = monster.position.x - playerCenter(player).x
  // Replace any remaining impulse. The first valid attacker keeps aggro.
  return {
    ...monster,
    hitstunUntilTick: toSimulationTick(tick + initialMonsterAiBalance.hitStunTicks),
    knockback: { startedAt: tick, direction: dx === 0 ? (facing === 'right' ? 1 : -1) : dx > 0 ? 1 : -1 },
    behavior: { kind: 'chase', aggro: { target, lostAt: null } },
  }
}

function resolveMonsterHits(
  players: SimulationPlayer[],
  monsters: readonly SimulationMonster[],
  tick: SimulationTick,
  mapInstanceId: MapInstanceId,
  context: CombatStepContext,
  events: CombatEvent[]
): void {
  for (const monster of monsters) {
    const { behavior, spawn } = monster
    if (
      monster.hp <= 0 ||
      behavior.kind !== 'attack' ||
      behavior.action.phase !== 'active' ||
      behavior.startedAt + initialMonsterAiBalance.windupTicks !== tick
    )
      continue
    const targetRef = behavior.action.target
    if (!targetRef) continue

    const index = players.findIndex(
      ({ characterId, lifeStartedTick }) => characterId === targetRef.characterId && lifeStartedTick === targetRef.lifeStartedTick
    )
    const player = players[index]
    if (!player || player.action.kind === 'death' || player.vitals.hp <= 0 || player.spawnProtected) continue
    if (
      !monsterCanReach(monster, playerFeet(player)) ||
      context.isObstructed(monsterHitbox(monster.position, monster.spawn.visualId), playerCenter(player))
    )
      continue

    const { characterId } = player
    const { playerStats } = context
    const { physicalDefense, magicDefense } = typeof playerStats === 'function' ? playerStats(characterId) : playerStats
    const damage = Math.max(1, spawn.attack - (spawn.damageType === 'physical' ? physicalDefense : magicDefense))
    const damaged = applyPlayerVitalEffects(player, [{ kind: 'damage', amount: damage }], tick)
    const effectiveDamage = player.vitals.hp - damaged.vitals.hp
    if (effectiveDamage === 0) continue

    events.push({
      kind: 'playerDamaged',
      tick,
      characterId,
      monsterId: monster.monsterId,
      encounterId: monster.encounterId,
      attackStartedTick: behavior.startedAt,
      damage,
      effectiveDamage,
    })
    if (damaged.vitals.hp === 0) {
      const death = enterPlayerDeath(damaged, tick, mapInstanceId, 'damage')
      players[index] = death.player
      events.push(death.event)
    } else {
      players[index] = {
        ...damaged,
        action: damaged.action.kind === 'attack' ? damaged.action : playerHurtAction(),
        movement: { ...damaged.movement, jumpBufferTicksRemaining: 0 },
      }
    }
  }
}

export function resolveCombat(
  players: readonly SimulationPlayer[],
  monsters: readonly SimulationMonster[],
  map: Pick<EncounterHitContext, 'tick' | 'mapId' | 'mapInstanceId'>,
  context: CombatStepContext,
  rng: RandomSource,
  events: CombatEvent[]
) {
  if (players.length === 0 || monsters.length === 0) return { players, monsters }
  const nextPlayers = [...players]
  const nextMonsters = [...monsters].sort((a, b) => (a.monsterId < b.monsterId ? -1 : Number(a.monsterId > b.monsterId)))
  const { balanceVersion, participant } = context
  resolvePlayerHits(nextMonsters, { ...map, players, balanceVersion, participant }, context, rng, events)
  resolveMonsterHits(nextPlayers, nextMonsters, map.tick, map.mapInstanceId, context, events)
  return { players: nextPlayers, monsters: nextMonsters }
}
