import {
  monsterAttackAtLevel,
  monsterDefenseAtLevel,
  monsterMaxHpAtLevel,
  slimeBody,
  type GameData,
  type NormalizedMap,
} from '@viesma/game-data'
import type { MonsterSpawnDefinition } from '@viesma/simulation'

export function getMonsterSpawnDefinitions(data: GameData, map: NormalizedMap): (MonsterSpawnDefinition & { readonly baseExp: number })[] {
  const manifest = data.world.maps.find(({ id }) => id === map.id)
  if (!manifest) throw new RangeError(`Missing validated map definition for ${map.id}`)
  if (manifest.recommendedLevels === null) return []
  const archetypes = new Map(data.monsters.map((archetype) => [archetype.id, archetype]))
  return map.monsterSpawns.map((spawn) => {
    const archetype = archetypes.get(spawn.monsterArchetypeId)
    if (!archetype || archetype.movement !== spawn.movement) throw new RangeError(`Invalid archetype for ${map.id}/${spawn.id}`)
    // Roam the supporting surface or the whole airspace, independent of the authored patrol markers.
    const floor = spawn.movement === 'ground' ? map.colliders.find(({ id }) => id === spawn.floorId)?.bounds : undefined
    if (spawn.movement === 'ground' && !floor) throw new RangeError('Missing monster floor: ' + spawn.id)
    const surface = floor ?? map.bounds
    const inset = archetype.visualId === 'slime' ? slimeBody.width / 2 : 0
    const bounds = {
      min: { x: surface.origin.x + inset, y: surface.origin.y },
      max: { x: surface.origin.x + surface.width - inset, y: floor ? surface.origin.y : surface.origin.y + surface.height },
    }
    return {
      spawnId: spawn.id,
      archetypeId: archetype.id,
      visualId: archetype.visualId,
      rank: archetype.rank,
      aggroRange: archetype.aggroRange,
      deaggroRange: archetype.deaggroRange,
      leashRange: archetype.leashRange,
      origin: spawn.position,
      bounds,
      movement: spawn.movement,
      maxHp: Number(monsterMaxHpAtLevel(archetype, spawn.level, data.monsterScaling)),
      baseExp: archetype.baseExp * spawn.level,
      patrolSpeed: archetype.patrolSpeed,
      chaseSpeed: archetype.chaseSpeed,
      attackReach: archetype.attackReach,
      attack: Number(monsterAttackAtLevel(archetype, spawn.level, data.monsterScaling)),
      defense: Number(monsterDefenseAtLevel(archetype, spawn.level, data.monsterScaling)),
      damageType: archetype.damageType,
    }
  })
}
