import { followCamera } from '../../apps/client/src/rendering/camera.ts'
import { bodySize, graybox, mapById } from '../../packages/simulation/test/graybox-walkthrough.mjs'

export async function guidePixelIsVisible(world, playerPosition) {
  const map = mapById.get(graybox.guide.mapId)
  const spawn = map.spawns.find(({ id }) => id === graybox.world.respawn.spawnId)
  const { position } = graybox.guide.npc
  const { width, height } = await world.boundingBox()
  const target = {
    x: (playerPosition ?? spawn.position).x + bodySize.width / 2,
    y: (playerPosition ?? spawn.position).y + bodySize.height / 2,
  }
  const { origin, scale } = followCamera(target, map.bounds, { width, height })
  const png = await world.screenshot()
  return world.evaluate(
    async (_element, { image, x, y }) => {
      const response = await globalThis.fetch(`data:image/png;base64,${image}`)
      const bitmap = await globalThis.createImageBitmap(await response.blob())
      const context = new globalThis.OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      context.drawImage(bitmap, 0, 0)
      const [red, green, blue] = context.getImageData(Math.round(x * bitmap.width), Math.round(y * bitmap.height), 1, 1).data
      bitmap.close()
      return Math.abs(red - 88) + Math.abs(green - 153) + Math.abs(blue - 133) < 30
    },
    { image: png.toString('base64'), x: ((position.x - origin.x) * scale) / width, y: ((position.y - 10 - origin.y) * scale) / height }
  )
}
