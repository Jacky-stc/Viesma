import type { LootResultCode } from '@viesma/protocol'

export function lootFeedback(kind: 'pickup' | 'consume', code: LootResultCode): string {
  if (code === 'PENDING') return kind === 'pickup' ? '正在拾取…' : '正在使用藥水…'
  if (code === 'CONFIRMED') return kind === 'pickup' ? '拾取成功' : '已使用藥水'
  const messages = {
    CONSUMED_NO_EFFECT: '藥水已消耗，未恢復數值',
    CONSUMED_DEAD: '使用完成，角色已死亡',
    INVALID_ITEM: '物品資料無效',
    BAG_FULL: '背包空間不足',
    SOURCE_CHANGED: '背包沒有對應的藥水，或來源已變更',
    INSUFFICIENT_CURRENCY: '貨幣不足',
    CURRENCY_LIMIT: '已達金幣上限',
    STALE_BINDING: '連線已更新，請重新操作',
    STALE_VERSION: '角色資料已更新，請重新操作',
    UNAVAILABLE: '目前無法操作',
    STALE_REQUEST: '請求已失效，請重新操作',
    REQUEST_CONFLICT: '請求內容衝突',
    BUSY: '伺服器忙碌，請重新操作',
    LOOT_UNAVAILABLE: '附近沒有可拾取的掉落物',
    LOOT_EXPIRED: '掉落物已過期',
    TOO_FAR: '離掉落物太遠',
    RESOURCE_FULL: '數值已滿',
    COOLDOWN: '藥水冷卻中',
  }
  return messages[code]
}
