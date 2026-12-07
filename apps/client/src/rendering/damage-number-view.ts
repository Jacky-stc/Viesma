import { Text } from 'pixi.js'

export function createDamageNumber(amount: number, critical: boolean, preview = false) {
  return new Text({
    text: preview ? `預覽 ${amount}` : String(amount),
    anchor: 0.5,
    style: {
      fontSize: 20,
      fontWeight: 'bold',
      fill: preview ? 0x91edff : critical ? 0xffdb75 : 0xffffff,
      stroke: { color: 0x2c1c21, width: 3 },
    },
  })
}

export function drawDamageNumber(view: Text, x: number, y: number, progress: number) {
  view.position.set(x, y - 22 - 32 * progress)
  view.alpha = Math.min(1, 2 * (1 - progress))
}
