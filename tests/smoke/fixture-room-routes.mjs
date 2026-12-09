import { URL } from 'node:url'

export async function routeFixtureRoom(page, fixture) {
  let seat
  await page.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) => {
    seat = await fixture.reserve(route.request().postDataJSON())
    await route.fulfill({ json: seat })
  })
  return () => seat
}

export async function routeFixtureTravel(page, fixture, beforeJoin = () => {}, onReserved, onRejected) {
  let seat
  await page.route('**/multiplayer/matchmake/joinById/*', async (route) => {
    await beforeJoin(route.request().postDataJSON())
    const pathname = new URL(route.request().url()).pathname
    const response = await route.fetch({ url: `http://${fixture.address}${pathname.slice('/multiplayer'.length)}` })
    if (!response.ok()) {
      const status = response.status()
      const headers = response.headers()
      const rejection = { pathname: '/multiplayer/matchmake/joinById/*', status, pageClosed: page.isClosed() }
      try {
        const body = await response.body()
        if (onRejected) {
          // Allowlist admission errors. Matchmaking bodies can contain session data.
          const message = body.toString()
          rejection.admissionError = message.match(
            /WORLD_TICK_BACKLOG|room is locked|room locked|invalid reconnection token|reconnection token expired/i
          )?.[0]
          const code = message.match(/"code"\s*:\s*(\d+)/)?.[1]
          if (code) rejection.code = Number(code)
        }
        onRejected?.(rejection)
        return await route.fulfill({ status, headers, body })
      } catch (error) {
        onRejected?.({ ...rejection, pageClosed: page.isClosed(), forwardingFailed: true })
        throw error
      }
    }
    seat = { ...(await response.json()), publicAddress: fixture.address }
    onReserved?.(seat)
    await route.fulfill({ json: seat })
  })
  return () => seat
}
