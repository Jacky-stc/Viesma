import { expect, test } from '@playwright/test'
import { bodySize, mapById } from '../../packages/simulation/test/graybox-walkthrough.mjs'

test('cavern follows the player across the pits, arena and upper ledges', async ({ page }, info) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/parallax.html*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"><main style="height:100vh"></main>' })
  )
  await page.goto('/parallax.html?appearanceDiagnostics=1')
  await page.evaluate(
    async ({ body, map }) => {
      const entry = '/src/rendering/world-renderer.ts'
      const { createWorldRenderer } = await import(entry)
      const config = '/src/rendering/character-preview.ts'
      const { defaultGameplayCharacter } = await import(config)
      const renderer = await createWorldRenderer(globalThis.document.querySelector('main'), body, new globalThis.AbortController().signal, {
        characterPreview: { current: defaultGameplayCharacter },
      })
      globalThis.drawCave = (x, y, full) => {
        renderer.render(
          { map, position: { x, y: y - body.height }, state: 'idle', facing: 'right', visualTick: 0 },
          full ? { origin: { x: 0, y: 0 }, zoom: 720 / map.bounds.height, layers: [], mode: 'graybox', showCollision: false } : undefined
        )
        return renderer.parallaxStats().loaded
      }
    },
    { body: bodySize, map: mapById.get('m4') }
  )
  for (const [name, width, height, x, y] of [
    ['full-map', 4096, 1280, 308, 1152],
    ['overview', 4096, 720, 308, 1152],
    ['step', 1280, 720, 820, 1008],
    ['crown', 1280, 720, 1490, 792],
    ['arena', 960, 600, 2050, 1152],
    ['gallery', 1440, 810, 3190, 888],
  ]) {
    await page.setViewportSize({ width, height })
    await expect
      .poll(async () =>
        page.evaluate(
          ([x, y, full]) => {
            const loaded = globalThis.drawCave(x, y, full)
            const host = globalThis.document.querySelector('main')
            return [
              loaded,
              host.querySelector('canvas').height,
              host.querySelector('canvas').width,
              JSON.parse(host.dataset.appearance).frontHairTextureAvailable,
            ]
          },
          [x, y, name === 'full-map']
        )
      )
      .toEqual([12, height, width, true])
    await page.screenshot({ path: info.outputPath(name + '.png') })
  }
  expect(errors).toEqual([])
})

test('arena draws both live crystal rigs and their shock snapshots', async ({ page }, info) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/parallax.html*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"><main style="height:100vh"></main>' })
  )
  await page.setViewportSize({ width: 960, height: 540 })
  await page.goto('/parallax.html')
  await page.evaluate(
    async ({ map, body }) => {
      const { createWorldRenderer } = await import('/src/rendering/world-renderer.ts')
      const host = globalThis.document.querySelector('main')
      const renderer = await createWorldRenderer(host, body, new globalThis.AbortController().signal, { diagnostics: true })
      const monsters = new Map(
        map.monsterSpawns
          .filter((s) => s.monsterArchetypeId.startsWith('crystal-'))
          .map((s) => [
            s.id,
            {
              position: s.position,
              archetypeId: s.monsterArchetypeId,
              state: 'patrol',
              visualTick: 0,
              generation: 1,
              facing: s.position.x < 2050 ? 'right' : 'left',
            },
          ])
      )
      globalThis.drawRigs = (hit) => {
        const damage = hit
          ? [...monsters].map(([targetId, m], i) => ({
              id: i + 1,
              targetId,
              kind: 'monster',
              generation: 1,
              ...m.position,
              amount: 10,
              progress: 0,
            }))
          : []
        renderer.render({
          map,
          position: { x: 2050, y: 1152 - body.height },
          state: 'idle',
          facing: 'right',
          visualTick: 0,
          monsters,
          peers: new Map(),
          damage,
        })
        return host.dataset.monsterSprites?.split(',').sort()
      }
    },
    { map: mapById.get('m4'), body: bodySize }
  )
  await expect.poll(() => page.evaluate(() => globalThis.drawRigs(false))).toEqual(['spawn_golem_1', 'spawn_scorpion_1'])
  await page.evaluate(() => globalThis.drawRigs(true))
  await page.screenshot({ path: info.outputPath('shock.png') })
  expect(errors).toEqual([])
})
