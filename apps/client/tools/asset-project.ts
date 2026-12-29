import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { addExperimentalParallax, buildAssetCatalog, readJson, validateTiledAssetReferences } from './asset-manifest.ts'

export const assetRoot = fileURLToPath(new URL('../../../content/assets/', import.meta.url))
const manifestFile = new URL('../../../content/assets/manifest.json', import.meta.url)
const mapsRoot = fileURLToPath(new URL('../../../packages/game-data/src/maps/', import.meta.url))
const parallaxManifest = new URL('../../../content/assets/experimental-parallax.json', import.meta.url)
const terrainManifest = new URL('../../../content/assets/experimental-terrain.json', import.meta.url)
const organicTerrainManifest = new URL('../../../content/assets/experimental-organic-terrain.json', import.meta.url)
const characterManifest = new URL('../../../content/assets/experimental-character.json', import.meta.url)
const modularCharacterManifest = new URL('../../../content/assets/experimental-modular-character.json', import.meta.url)
const hoodieManifest = new URL('../../../content/assets/experimental-hoodie-01.json', import.meta.url)
const weaponManifest = new URL('../../../content/assets/experimental-training-sword-01.json', import.meta.url)
const attackManifest = new URL('../../../content/assets/experimental-beginner-attack.json', import.meta.url)
const staffManifest = new URL('../../../content/assets/experimental-staff-cast-01.json', import.meta.url)
const v2Manifest = new URL('../../../content/assets/experimental-beginner-v2.json', import.meta.url)
const characterManifests = [
  characterManifest,
  modularCharacterManifest,
  hoodieManifest,
  weaponManifest,
  attackManifest,
  staffManifest,
  v2Manifest,
]
export const watchedManifestPaths = [manifestFile, parallaxManifest, terrainManifest, organicTerrainManifest, ...characterManifests].map(
  (file) => fileURLToPath(file)
)
const parallaxRoot = fileURLToPath(new URL('../../../art/source/environments/', import.meta.url))

const productionCharacterAtlasIds = new Set([
  'beginner-base-body-atlas',
  'beginner-base-body-idle-atlas',
  'beginner-modular-body-atlas',
  'beginner-face-01-atlas',
  'beginner-back-hair-red-01-atlas',
  'beginner-front-hair-red-01-atlas',
  'beginner-staff-cast-01-atlas',
  'thorn-staff-01-atlas',
  'staff-flame-01-atlas',
  'fire-impact-01-atlas',
])

export function loadProjectAssets(development = false, experimental = development) {
  const experimentalAtlases = experimental
    ? [terrainManifest, organicTerrainManifest, ...characterManifests].map((file) => readJson(readFileSync(file), file.pathname))
    : [characterManifest, modularCharacterManifest, staffManifest].map((file) => {
        const manifest = JSON.parse(readFileSync(file, 'utf8')) as {
          schemaVersion: number
          atlases: { id: string }[]
        }

        return {
          ...manifest,
          atlases: manifest.atlases.filter(({ id }) => productionCharacterAtlasIds.has(id)),
        }
      })
  if (!experimental) experimentalAtlases.push(readJson(readFileSync(organicTerrainManifest), organicTerrainManifest.pathname))
  const assets = buildAssetCatalog(readJson(readFileSync(manifestFile), 'manifest.json'), assetRoot, development, ...experimentalAtlases)
  const registeredAtlasIds = new Set(assets.catalog.atlases.map(({ id }) => id))

  for (const id of productionCharacterAtlasIds) {
    if (!registeredAtlasIds.has(id)) {
      throw new Error(`Missing required character atlas: ${id}`)
    }
  }
  const mapFiles = readdirSync(mapsRoot)
    .filter((file) => /^(?:village|m[1-6])\.json$/.test(file))
    .sort()
  validateTiledAssetReferences(mapsRoot, mapFiles, assets)
  return addExperimentalParallax(
    assets,
    readJson(readFileSync(parallaxManifest), 'experimental-parallax.json'),
    parallaxRoot,
    assetRoot,
    development
  )
}
