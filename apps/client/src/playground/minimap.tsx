import type { WorldPoint } from '@viesma/domain'
import { initialPhysicsBalance, type NormalizedMap } from '@viesma/game-data'
import type { Ref } from 'react'

export type DrawMinimap = (map: NormalizedMap, name: string, position: WorldPoint) => void

export function Minimap({ panelRef }: { readonly panelRef: Ref<HTMLDetailsElement> }) {
  return (
    <details
      className="playground-minimap"
      ref={panelRef}
      open
      hidden
    >
      <summary>
        <span data-map-name />
      </summary>
      <svg
        aria-hidden="true"
        preserveAspectRatio="xMidYMid meet"
      />
    </details>
  )
}

export function minimapGeometry(map: NormalizedMap) {
  // Keep the world origin and aspect ratio in the viewBox so resize needs no geometry work.
  const { origin, width, height } = map.bounds
  return {
    viewBox: [origin.x, origin.y, width, height].join(' '),
    platforms: map.colliders.map(({ bounds: { origin: start, width }, kind }) => ({
      kind,
      start,
      end: { x: start.x + width, y: start.y },
    })),
    npcs: map.npcs.map(({ position }) => position),
    portals: map.portals.map(({ bounds: { origin, width, height } }) => ({
      x: origin.x + width / 2,
      y: origin.y + height,
    })),
  }
}

export function attachMinimap(panel: HTMLDetailsElement, signal: AbortSignal) {
  // The scene owns the SVG contents and updates the marker on its existing render frame.
  const svg = panel.querySelector('svg')
  const title = panel.querySelector('[data-map-name]')
  if (!svg || !title) throw new Error('Missing minimap elements')
  let currentMap: NormalizedMap | undefined
  let previous: WorldPoint | undefined

  function line(kind: string, start: WorldPoint, end = start) {
    const element = panel.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'line')
    element.setAttribute('class', kind)
    element.setAttribute('vector-effect', 'non-scaling-stroke')
    element.setAttribute('x1', String(start.x))
    element.setAttribute('y1', String(start.y))
    element.setAttribute('x2', String(end.x))
    element.setAttribute('y2', String(end.y))
    return element
  }

  const player = panel.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g')
  player.append(line('minimap-player', { x: 0, y: 0 }))

  const clear = () => {
    currentMap = undefined
    previous = undefined
    svg.replaceChildren()
    svg.removeAttribute('viewBox')
    title.textContent = ''
    panel.hidden = true
  }
  signal.addEventListener('abort', clear, { once: true })

  const draw: DrawMinimap = (map, name, position) => {
    if (signal.aborted) return
    if (map !== currentMap) {
      const geometry = minimapGeometry(map)
      currentMap = map
      title.textContent = name
      svg.setAttribute('viewBox', geometry.viewBox)
      svg.replaceChildren(
        ...geometry.platforms.map(({ kind, start, end }) => line(`minimap-${kind}`, start, end)),
        ...geometry.npcs.map((point) => line('minimap-npc', point)),
        ...geometry.portals.map((point) => line('minimap-portal', point)),
        player
      )
      panel.hidden = false
    }
    if (previous?.x !== position.x || previous.y !== position.y) {
      const x = position.x + initialPhysicsBalance.bodyWidthWorldUnits / 2
      const y = position.y + initialPhysicsBalance.bodyHeightWorldUnits
      player.setAttribute('transform', `translate(${x} ${y})`)
      previous = position
    }
  }
  return { draw, clear }
}
