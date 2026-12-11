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
    async (_element, { image, bounds }) => {
      const response = await globalThis.fetch(`data:image/png;base64,${image}`)
      const bitmap = await globalThis.createImageBitmap(await response.blob())
      const context = new globalThis.OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      context.drawImage(bitmap, 0, 0)
      const left = Math.max(0, Math.floor(bounds.left * bitmap.width))
      const top = Math.max(0, Math.floor(bounds.top * bitmap.height))
      const right = Math.min(bitmap.width, Math.ceil(bounds.right * bitmap.width))
      const bottom = Math.min(bitmap.height, Math.ceil(bounds.bottom * bitmap.height))
      bitmap.close()
      if (right <= left || bottom <= top) return false
      const pixels = context.getImageData(left, top, right - left, bottom - top).data
      let guidePixels = 0
      for (let index = 0; index < pixels.length; index += 4) {
        const distance = Math.abs(pixels[index] - 88) + Math.abs(pixels[index + 1] - 153) + Math.abs(pixels[index + 2] - 133)
        if (distance < 30) guidePixels++
      }
      return guidePixels >= 3
    },
    {
      image: png.toString('base64'),
      bounds: {
        left: ((position.x - 16 - origin.x) * scale) / width,
        top: ((position.y - 48 - origin.y) * scale) / height,
        right: ((position.x + 16 - origin.x) * scale) / width,
        bottom: ((position.y - origin.y) * scale) / height,
      },
    }
  )
}
