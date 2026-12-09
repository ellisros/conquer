import { fbm, hash } from '../world/noise'
import type { World } from '../world/types'

export interface Terrain {
  /** packed ABGR colour of every pixel with no owner */
  base: Uint32Array
  /** 0..255 brightness variation per land pixel, reused when tinting owned land */
  shade: Uint8Array
}

const cache = new WeakMap<World, Terrain>()
const pack = (r: number, g: number, b: number) => (255 << 24) | (clamp(b) << 16) | (clamp(g) << 8) | clamp(r)
const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0)
const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

const OCEAN = [44, 100, 156], SHORE = [96, 160, 206]
const JUNGLE = [58, 128, 72], GRASS = [112, 164, 84], BOREAL = [84, 124, 88], DRY = [214, 190, 130], SNOW = [236, 240, 244], ROCK = [150, 140, 124]

/** Biome colouring from latitude and noise; water gets a shallow-shore gradient. Cached per world. */
export function terrainOf(world: World): Terrain {
  const hit = cache.get(world)
  if (hit) return hit
  const { w, h, land } = world
  const base = new Uint32Array(w * h)
  const shade = new Uint8Array(w * h)

  // Distance to land for water pixels (two-pass chamfer, capped).
  const CAP = 9
  const dist = new Uint8Array(w * h).fill(CAP)
  for (let i = 0; i < dist.length; i++) if (land[i]) dist[i] = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    if (x > 0) dist[i] = Math.min(dist[i], dist[i - 1] + 1)
    if (y > 0) dist[i] = Math.min(dist[i], dist[i - w] + 1)
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x
    if (x < w - 1) dist[i] = Math.min(dist[i], dist[i + 1] + 1)
    if (y < h - 1) dist[i] = Math.min(dist[i], dist[i + w] + 1)
  }

  for (let y = 0; y < h; y++) {
    const lat = Math.abs(world.latOf(y))
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!land[i]) {
        const t = Math.max(0, 1 - (dist[i] - 1) / 8)
        const n = (hash(x, y, 11) - 0.5) * 6
        const c = mix(OCEAN, SHORE, t * t * 0.9)
        base[i] = pack(c[0] + n, c[1] + n, c[2] + n)
        continue
      }
      const moist = fbm(x / 80, y / 80, 3, 3)
      const ridge = fbm(x / 28, y / 28, 8, 3)
      const la = lat + (moist - 0.5) * 14
      let c = mix(mix(GRASS, JUNGLE, smooth(0.35, 0.6, moist) * (1 - smooth(10, 22, la))), BOREAL, smooth(42, 58, la))
      const dry = smooth(0.0, 1, 1 - smooth(0.35, 0.6, moist)) * smooth(10, 20, lat) * (1 - smooth(32, 44, lat))
      c = mix(c, DRY, dry * 0.9)
      c = mix(c, ROCK, smooth(0.6, 0.72, ridge) * 0.7)
      c = mix(c, SNOW, smooth(60 + (moist - 0.5) * 10, 72, lat) + smooth(0.74, 0.84, ridge) * 0.5)
      const j = hash(x, y, 7)
      shade[i] = (j * 255) | 0
      const f = 0.94 + j * 0.1
      // Coast outline: darker where land meets water.
      const coast = dist[i] === 0 && (x === 0 || !land[i - 1] || x === w - 1 || !land[i + 1] || y === 0 || !land[i - w] || y === h - 1 || !land[i + w]) ? 0.8 : 1
      base[i] = pack(c[0] * f * coast, c[1] * f * coast, c[2] * f * coast)
    }
  }
  const t = { base, shade }
  cache.set(world, t)
  return t
}
