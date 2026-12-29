import type { OwnerInventory, OwnerProgression } from '@viesma/protocol'

const numbers = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })

export function hudNumber(value: number | undefined) {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? numbers.format(value) : '—'
}

export function hudProgress(current: number | undefined, maximum: number | undefined, separator = ' / ') {
  const ratio =
    current !== undefined && Number.isFinite(current) && maximum !== undefined && Number.isFinite(maximum) && maximum > 0
      ? Math.min(1, Math.max(0, current / maximum))
      : 0
  return { ratio, text: `${hudNumber(current)}${separator}${hudNumber(maximum)}` }
}

export function hudPotions(bag: OwnerInventory['bag'] | undefined) {
  if (!bag) return undefined
  let hpPotion = 0
  let mpPotion = 0
  for (const item of bag) {
    if (item?.itemDefinitionId === 'hp_potion') hpPotion += item.quantity
    if (item?.itemDefinitionId === 'mp_potion') mpPotion += item.quantity
  }
  return { hpPotion, mpPotion }
}

export function hudExperience(progression: Pick<OwnerProgression, 'expWithinLevel' | 'nextLevelExp'> | undefined) {
  if (progression?.nextLevelExp === null) return { ratio: 1, text: '已達上限' }
  return hudProgress(progression?.expWithinLevel, progression?.nextLevelExp, '/')
}
