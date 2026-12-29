import { describe, expect, it } from 'vitest'
import { hudExperience, hudNumber, hudPotions, hudProgress } from '../src/playground/hud-values'

describe('gameplay HUD values', () => {
  it('presents authoritative HP and MP as integer text and bounded fill', () => {
    expect(hudProgress(43, 50)).toEqual({ ratio: 0.86, text: '43 / 50' })
    expect(hudProgress(29, 30)).toEqual({ ratio: 29 / 30, text: '29 / 30' })
    expect(hudProgress(52, 50)).toEqual({ ratio: 1, text: '52 / 50' })
    expect(hudProgress(-1, 50)).toEqual({ ratio: 0, text: '— / 50' })
  })

  it('uses within-level experience and the cap sentinel', () => {
    expect(hudExperience({ expWithinLevel: 0, nextLevelExp: 100 })).toEqual({ ratio: 0, text: '0/100' })
    expect(hudExperience({ expWithinLevel: 100, nextLevelExp: 300 })).toEqual({ ratio: 1 / 3, text: '100/300' })
    expect(hudExperience({ expWithinLevel: 0, nextLevelExp: null })).toEqual({ ratio: 1, text: '已達上限' })
  })

  it('guards missing or invalid initial values', () => {
    expect(hudExperience(undefined)).toEqual({ ratio: 0, text: '—/—' })
    expect(hudProgress(7, 0)).toEqual({ ratio: 0, text: '7 / 0' })
    expect(hudProgress(7, Infinity)).toEqual({ ratio: 0, text: '7 / —' })
    expect(hudProgress(NaN, 50)).toEqual({ ratio: 0, text: '— / 50' })
    expect(hudPotions(undefined)).toBeUndefined()
  })

  it('sums split potion stacks and formats quantities and currency consistently', () => {
    const bag = [
      { itemDefinitionId: 'hp_potion', quantity: 1000 },
      null,
      { itemDefinitionId: 'mp_potion', quantity: 3 },
      { itemDefinitionId: 'training_sword', quantity: 1 },
      { itemDefinitionId: 'hp_potion', quantity: 5 },
    ]
    expect(hudPotions([])).toEqual({ hpPotion: 0, mpPotion: 0 })
    expect(hudPotions(bag)).toEqual({ hpPotion: 1005, mpPotion: 3 })
    expect(hudNumber(1005)).toBe('1,005')
    expect(hudNumber(50083)).toBe('50,083')
    expect(hudNumber(0)).toBe('0')
  })
})
