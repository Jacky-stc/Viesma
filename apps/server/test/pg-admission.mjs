import { Server } from '@colyseus/core'
import { WebSocketTransport } from '@colyseus/ws-transport'
import { MapRoomSchema, readPublicPlayers } from '@viesma/network-colyseus'
import { inputFrameMessage, mapRoomJoinedMessage, ownerInventoryMessage, villageMapRoomName } from '@viesma/protocol'
import { expect, vi } from 'vitest'
import { createMapRoomClass } from '../src/adapters/map-room.ts'
import { createAuthSecurity } from '../src/auth/security.ts'

export async function verifyVillageSeats(world, version, play, accounts, advance) {
  // Use the SDK's Node transport to send the same cookie and Origin as the browser.
  vi.stubGlobal('WebSocket', undefined)
  const transport = new WebSocketTransport({ maxPayload: 4096 })
  const server = new Server({ transport, gracefullyShutdown: false, greet: false })
  const peers = []
  try {
    const { Client } = await import('@colyseus/sdk')
    const origin = 'http://127.0.0.1'
    const { sessionHash } = createAuthSecurity({ origin, secureCookies: false })
    server.define(villageMapRoomName, createMapRoomClass(world, version, 15, 'village', { play, origin, sessionHash }))
    await server.listen(0, '127.0.0.1')
    for (const { token, joinTicket, id } of accounts) {
      const client = new Client(origin + ':' + transport.server.address().port, {
        headers: { Origin: origin, Cookie: 'viesma-session=' + token },
      })
      const room = await client.joinOrCreate(villageMapRoomName, { ...version, joinTicket }, MapRoomSchema)
      room.reconnection.enabled = false
      const peer = { room, id }
      peers.push(peer)
      room.onMessage('*', () => {})
      room.onMessage(mapRoomJoinedMessage, (m) => (peer.binding = m))
      room.onMessage(ownerInventoryMessage, (m) => (peer.inventory = m))
      advance()
    }
    const full = peers.slice(0, 20)
    expect(new Set(full.map((p) => p.room.roomId)).size).toBe(1)
    expect(peers[20].room.roomId).not.toBe(full[0].room.roomId)
    await expect
      .poll(() => {
        advance()
        return peers.map((p) => p.room.state.players.size)
      })
      .toEqual([...Array(20).fill(20), 1])
    await expect.poll(() => peers.every((p) => p.binding?.characterId === p.id && Boolean(p.inventory))).toBe(true)
    const visible = readPublicPlayers(full[0].room.state)
    for (const p of peers) {
      if (p !== peers[20]) expect(readPublicPlayers(p.room.state)).toEqual(visible)
      expect(JSON.stringify(p.inventory)).toContain('starter:' + p.id)
      expect(JSON.stringify(p.room.state)).not.toContain('starter:')
      for (const other of peers) if (other !== p) expect(JSON.stringify(p.inventory)).not.toContain('starter:' + other.id)
    }
    // Exercise the WebSocket message-size boundary on the spare room.
    const spare = peers[20].room
    const closed = Promise.withResolvers()
    spare.onLeave((code) => closed.resolve(code))
    spare.send(inputFrameMessage, 'x'.repeat(4097))
    expect(await closed.promise).toBe(1009)
    expect(full.every((p) => p.room.state.players.size === 20)).toBe(true)
  } finally {
    await Promise.allSettled(peers.filter((p) => p.room.connection.isOpen).map((p) => p.room.leave()))
    await server.gracefullyShutdown(false)
    vi.unstubAllGlobals()
  }
}
