import { isOnlineMapId, isWireId, type CharacterSelection, type CharacterSummary, type OnlineMapId } from '@viesma/protocol'

export interface RoomLocation {
  readonly roomId: string
  readonly mapId: OnlineMapId
  readonly mapEpoch: number
}
interface Resume {
  readonly reconnectToken: string
  readonly targets: readonly RoomLocation[]
}
interface SavedPlay {
  readonly characterId: string
  readonly sessionEpoch: string
  readonly resume?: Resume
}
export interface SelectedPlay {
  readonly character: CharacterSummary
  readonly selection: CharacterSelection | { readonly sessionEpoch: string; readonly resume: Resume }
}
const key = 'viesma.play.v1'
export function savePlay(play: SavedPlay | null) {
  try {
    if (play) sessionStorage.setItem(key, JSON.stringify(play))
    else sessionStorage.removeItem(key)
  } catch {
    // Storage may be disabled. In-memory play and socket recovery still work.
  }
}
function locationValid(value: unknown): value is RoomLocation {
  if (!value || typeof value !== 'object') return false
  const { roomId, mapId, mapEpoch } = value as Partial<RoomLocation>
  return (
    isWireId(roomId) &&
    /^[a-zA-Z0-9_-]+$/.test(roomId) &&
    isOnlineMapId(mapId) &&
    typeof mapEpoch === 'number' &&
    Number.isSafeInteger(mapEpoch) &&
    mapEpoch >= 0
  )
}
export function readPlay(): SavedPlay | undefined {
  try {
    // A newly opened tab may inherit a copy of the opener's storage.
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (navigation?.type !== 'reload') return
    const raw = sessionStorage.getItem(key)
    if (!raw) return
    const play = JSON.parse(raw) as SavedPlay
    if (!isWireId(play.characterId) || !isWireId(play.sessionEpoch)) return
    const resume = play.resume
    if (resume === undefined) return play
    if (
      isWireId(resume.reconnectToken) &&
      Array.isArray(resume.targets) &&
      resume.targets.length >= 1 &&
      resume.targets.length <= 2 &&
      resume.targets.every(locationValid)
    )
      return play
  } catch {
    // Never send malformed storage or expose its contents in diagnostics.
  }
}
