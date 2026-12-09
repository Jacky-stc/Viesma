export function capacityCombatFixture(data) {
  return {
    ...data,
    monsters: data.monsters.map((monster) => (monster.id === 'slime' ? { ...monster, baseHp: 500_000, attackReach: 20 } : monster)),
    tiledMaps: data.tiledMaps.map((map) => {
      if (map.id !== 'm1') return map
      return {
        ...map,
        spawns: map.spawns.map((spawn) => (spawn.id === 'spawn_from_village' ? { ...spawn, position: { x: 411, y: 848 } } : spawn)),
        monsterSpawns: map.monsterSpawns.map((spawn) => {
          const index = ['spawn_slime_1', 'spawn_slime_2', 'spawn_slime_3'].indexOf(spawn.id)
          if (index < 0) return spawn
          const x = 452 + index * 6
          return { ...spawn, position: { x, y: 896 }, floorId: 'forest_entrance_ground', patrolMinX: x - 1, patrolMaxX: x + 1 }
        }),
      }
    }),
  }
}
