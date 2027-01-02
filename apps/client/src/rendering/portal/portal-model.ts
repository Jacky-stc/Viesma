import { z } from 'zod'
export const portalParametersSchema = z
  .object({
    pillarWidth: z.number().min(40).max(350),
    pillarHeight: z.number().min(80).max(600),
    pillarBrightness: z.number().min(0).max(1),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    groundWidth: z.number().min(30).max(450),
    groundHeight: z.number().min(10).max(180),
    groundBrightness: z.number().min(0).max(1),
    lineSpeed: z.number().min(0).max(160),
    lineSway: z.number().min(0).max(35),
    lineBrightness: z.number().min(0).max(1),
    particleCount: z.number().int().min(0).max(32),
    particleSpeed: z.number().min(5).max(80),
  })
  .strict()
export type PortalParameters = z.infer<typeof portalParametersSchema>
const dataImage = z
  .string()
  .max(16_000_000)
  .regex(/^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/)
export const portalAssetSchema = z
  .object({
    name: z.string().min(1).max(200),
    original: dataImage,
    processed: z
      .string()
      .max(16_000_000)
      .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/),
    width: z.number().int().min(1).max(2048),
    height: z.number().int().min(1).max(2048),
    transparent: z.number().int().nonnegative(),
    partial: z.number().int().nonnegative(),
    edgeMaxAlpha: z.number().int().min(0).max(255),
  })
  .strict()
  .refine((a) => a.transparent + a.partial <= a.width * a.height)
export type PortalAsset = z.infer<typeof portalAssetSchema>
export const portalProjectSchema = z
  .object({
    version: z.literal(1),
    kind: z.literal('portal-effect'),
    parameters: portalParametersSchema,
    pillar: portalAssetSchema,
    ground: portalAssetSchema,
  })
  .strict()
export type PortalProject = z.infer<typeof portalProjectSchema>
export const fract = (x: number) => x - Math.floor(x)
export function smooth(x: number): number {
  const a = Math.max(0, Math.min(1, x))
  return a * a * (3 - 2 * a)
}
export function envelope(u: number): number {
  return smooth(u / 0.17) * smooth((1 - u) / 0.27)
}
// u starts at the ground, increases upward; constant distance is a moving crest at du/dt > 0.
export function lineCenter(u: number, distance: number, p: PortalParameters, side: -1 | 1): number {
  const h = p.pillarHeight * 0.85
  return (
    side * p.pillarWidth * (0.21 - 0.13 * u) + p.lineSway * Math.sin(((u * h - distance) * 2 * Math.PI) / 105 + (side === -1 ? 0 : 1.9))
  )
}
export function particlePhase(distance: number, h: number, offset: number): number {
  return fract(distance / Math.max(1, h) + offset)
}
