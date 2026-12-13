const minute = 60_000

export const credentialLimits = {
  register: { ip: 10, account: 4, windowMs: 10 * minute },
  login: { ip: 30, account: 8, windowMs: 10 * minute },
}

const keyCapacity = 4096
export const maxCredentialOperations = 2

export function createCredentialLimiter(now = () => performance.now()) {
  const entries = new Map<string, { count: number; expires: number }>()
  let nextSweep = 0

  function consume(key: string, max: number, windowMs: number, time: number) {
    const entry = entries.get(key)
    if (!entry || entry.expires <= time) {
      if (!entry && entries.size >= keyCapacity) return minute
      entries.set(key, { count: 1, expires: time + windowMs })
      return 0
    }
    if (entry.count >= max) return entry.expires - time
    entry.count++
    return 0
  }

  return (operation: keyof typeof credentialLimits, ip: string, handle: string) => {
    const time = now()
    if (time >= nextSweep) {
      for (const [key, { expires }] of entries) {
        if (expires <= time) entries.delete(key)
      }
      nextSweep = time + minute
    }
    const { ip: ipLimit, account, windowMs } = credentialLimits[operation]
    return consume(`${operation}:ip:${ip}`, ipLimit, windowMs, time) || consume(`${operation}:handle:${handle}`, account, windowMs, time)
  }
}
