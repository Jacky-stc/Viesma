import { bagSlotCount, stackableItemLimit, type ItemDefinitionId } from '@viesma/domain'
import { villagePotionPrices, type ItemDefinition } from '@viesma/game-data'
import type { LootResultCode } from '@viesma/protocol'
import { useState } from 'react'

const maxQuantity = bagSlotCount * stackableItemLimit
const feedback: Partial<Record<LootResultCode, string>> = {
  PENDING: '等待伺服器確認…',
  CONFIRMED: '購買成功',
  INSUFFICIENT_CURRENCY: '貨幣不足',
  BAG_FULL: '背包空間不足',
  INVALID_ITEM: '商品或數量無效',
  TOO_FAR: '離 Guide 太遠',
  UNAVAILABLE: '目前無法與 Guide 交易',
  STALE_VERSION: '角色資料已更新，請重新購買',
}

interface PotionShopProps {
  readonly currency: number
  readonly items: readonly ItemDefinition[]
  readonly status: LootResultCode | undefined
  readonly unavailable: boolean
  readonly purchase: (itemDefinitionId: ItemDefinitionId, quantity: number) => void
}

export function PotionShop({ currency, items, status, unavailable, purchase }: PotionShopProps) {
  const [selected, setSelected] = useState('hp_potion')
  const [quantity, setQuantity] = useState('1')
  const amount = Number(quantity)
  const valid = Number.isSafeInteger(amount) && amount > 0 && amount <= maxQuantity
  const pending = status === 'PENDING'
  return (
    <div className="potion-shop">
      <p>
        持有貨幣 <strong>{currency}</strong>
      </p>
      <div
        role="group"
        aria-label="商品"
      >
        {Object.entries(villagePotionPrices).map(([id, price]) => {
          const item = items.find((definition) => definition.id === id)
          if (item?.kind !== 'consumable') return null
          return (
            <button
              type="button"
              key={id}
              disabled={pending}
              aria-pressed={selected === id}
              onClick={() => setSelected(id)}
            >
              <span
                className="potion-shop-icon"
                data-resource={item.resource}
                aria-hidden="true"
              />
              <span>
                {item.name} · {price}／瓶
                <br />
                恢復 {item.restoreAmount} {item.resource.toUpperCase()}
              </span>
            </button>
          )
        })}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (valid && !pending && !unavailable) purchase(selected as ItemDefinitionId, amount)
        }}
      >
        <label>
          數量{' '}
          <input
            type="number"
            min={1}
            max={maxQuantity}
            step={1}
            inputMode="numeric"
            value={quantity}
            disabled={pending}
            onChange={(event) => setQuantity(event.target.value)}
          />
        </label>
        <span>總價 {valid ? amount * (villagePotionPrices[selected] ?? 0) : '—'}</span>
        <button
          type="submit"
          disabled={!valid || pending || unavailable}
        >
          購買
        </button>
      </form>
      <p role="status">{status && (feedback[status] ?? '購買未完成，請重試')}</p>
    </div>
  )
}
