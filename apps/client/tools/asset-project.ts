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
const characterManifests = [characterManifest, modularCharacterManifest, hoodieManifest, weaponManifest, attackManifest, staffManifest]
export const characterManifestPaths = characterManifests.map((file) => fileURLToPath(file))
const parallaxRoot = fileURLToPath(new URL('../../../art/source/environments/', import.meta.url))

export function loadProjectAssets(development = false, experimental = development) {
  const experimentalAtlases = experimental
    ? [terrainManifest, organicTerrainManifest, ...characterManifests].map((file) => readJson(readFileSync(file), file.pathname))
    : []
  const assets = buildAssetCatalog(readJson(readFileSync(manifestFile), 'manifest.json'), assetRoot, development, ...experimentalAtlases)
  const mapFiles = readdirSync(mapsRoot)
    .filter((file) => /^(?:village|m[1-6])\.json$/.test(file))
    .sort()
  validateTiledAssetReferences(mapsRoot, mapFiles, assets)
  return experimental
    ? addExperimentalParallax(
        assets,
        readJson(readFileSync(parallaxManifest), 'experimental-parallax.json'),
        parallaxRoot,
        assetRoot,
        development
      )
    : assets
}
