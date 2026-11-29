import { URL } from 'node:url'

export async function routeFixtureRoom(page, fixture) {
  let seat
  await page.route('**/multiplayer/matchmake/joinOrCreate/map', async (route) => {
    seat = await fixture.reserve(route.request().postDataJSON())
    await route.fulfill({ json: seat })
  })
  return () => seat
}

export async function routeFixtureTravel(page, fixture, beforeJoin = () => {}, onReserved) {
  let seat
  await page.route('**/multiplayer/matchmake/joinById/*', async (route) => {
    await beforeJoin(route.request().postDataJSON())
    const pathname = new URL(route.request().url()).pathname
    const response = await route.fetch({ url: `http://${fixture.address}${pathname.slice('/multiplayer'.length)}` })
    if (!response.ok()) return route.fulfill({ response })
    seat = { ...(await response.json()), publicAddress: fixture.address }
    onReserved?.(seat)
    await route.fulfill({ json: seat })
  })
  return () => seat
}
