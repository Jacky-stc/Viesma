import { Buffer } from 'node:buffer'
import { performance } from 'node:perf_hooks'
import { clearTimeout, setTimeout } from 'node:timers'

export async function delayRoomTraffic(page, fixtureAddress, oneWayMilliseconds, extraDownstreamDelay = () => 0) {
  const upstream = []
  const downstream = []
  await page.routeWebSocket(
    ({ host }) => host === fixtureAddress,
    (socket) => {
      const server = socket.connectToServer()
      const pending = new Set()
      function relay(message, destination, samples, extraDelay = 0) {
        const start = performance.now()
        const timer = setTimeout(() => {
          pending.delete(timer)
          const deliveredAt = performance.now()
          samples.push({ deliveredAt, delay: deliveredAt - start, bytes: Buffer.byteLength(message) })
          destination.send(message)
        }, oneWayMilliseconds + extraDelay)
        pending.add(timer)
      }
      function close(destination, code, reason) {
        for (const timer of pending) clearTimeout(timer)
        pending.clear()
        destination.close({ code, reason })
      }
      socket.onClose((code, reason) => close(server, code, reason))
      server.onClose((code, reason) => close(socket, code, reason))
      socket.onMessage((message) => relay(message, server, upstream))
      server.onMessage((message) => relay(message, socket, downstream, extraDownstreamDelay(message)))
    }
  )
  return { upstream, downstream }
}
