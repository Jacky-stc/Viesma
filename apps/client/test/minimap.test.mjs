import { loadGrayboxGameData } from '@viesma/game-data'
import { describe, expect, it } from 'vitest'
import { minimapGeometry } from '../src/playground/minimap'

describe('minimap geometry', () => {
  it('preserves a nonzero viewBox origin and world-space marker anchors', () => {
    const geometry = minimapGeometry({
      bounds: { origin: { x: -200, y: 50 }, width: 800, height: 300 },
      colliders: [{ kind: 'oneWay', bounds: { origin: { x: -100, y: 200 }, width: 150 } }],
      npcs: [{ position: { x: -75, y: 200 } }],
      portals: [{ bounds: { origin: { x: 90, y: 140 }, width: 20, height: 60 } }],
    })
    expect(geometry).toEqual({
      viewBox: '-200 50 800 300',
      platforms: [{ kind: 'oneWay', start: { x: -100, y: 200 }, end: { x: 50, y: 200 } }],
      npcs: [{ x: -75, y: 200 }],
      portals: [{ x: 100, y: 200 }],
    })
  })

  const { tiledMaps, guide } = loadGrayboxGameData()
  expect(tiledMaps).toHaveLength(7)
  it.each(tiledMaps.map((map) => [map.id, map]))('uses the normalized terrain and markers for %s', (_id, map) => {
    const { viewBox, platforms, npcs, portals } = minimapGeometry(map)
    const { origin, width, height } = map.bounds
    expect(viewBox.split(' ').map(Number)).toEqual([origin.x, origin.y, width, height])
    expect(platforms).toHaveLength(map.colliders.length)
    for (const [index, { kind, bounds }] of map.colliders.entries()) {
      expect(platforms[index]).toEqual({
        kind,
        start: bounds.origin,
        end: { x: bounds.origin.x + bounds.width, y: bounds.origin.y },
      })
    }
    expect(npcs).toEqual(map.id === guide.mapId ? [guide.npc.position] : [])
    expect(portals).toHaveLength(map.portals.length)
    for (const [index, { bounds }] of map.portals.entries()) {
      expect(portals[index]).toEqual({ x: bounds.origin.x + bounds.width / 2, y: bounds.origin.y + bounds.height })
    }
  })
})
