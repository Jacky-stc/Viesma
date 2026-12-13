export interface CharacterSummary {
  readonly characterId: string
  readonly name: string
  readonly level: number
  readonly className: 'Beginner'
}

export interface CharacterListView {
  readonly characters: readonly CharacterSummary[]
  readonly playEnabled: boolean
}

export interface CharacterSelection {
  readonly sessionEpoch: string
  readonly joinTicket: string
}

export type CharacterError =
  'AUTH_REQUIRED' | 'INVALID_NAME' | 'NAME_TAKEN' | 'CHARACTER_LIMIT' | 'CHARACTER_NOT_FOUND' | 'SESSION_IN_USE' | 'PLAY_UNAVAILABLE'

export function normalizeCharacterName(value: string) {
  const name = value.normalize('NFKC')
  const length = [...name].length
  if (length < 2 || length > 12 || !/^[\p{L}\p{N}_]+$/u.test(name)) return undefined
  return { name, key: name.toLowerCase() }
}
