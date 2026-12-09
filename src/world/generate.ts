import { fbm, valueNoise } from './noise'
import { prepareWorld } from './world'
import { mulberry32 } from '../sim/rng'

export const WORLD_W = 2064
export const WORLD_H = 1090

/** Seeded continents-and-islands world at full resolution. */
export function generateWorld(seed: number, w = WORLD_W, h = WORLD_H) {
  const rnd = mulberry32(seed >>> 0)
  const s = Math.floor(rnd() * 1e6)
  // Height field at half resolution, upsampled with extra coastline detail.
  const hw = w >> 1, hh = h >> 1
  const hf = new Float32Array(hw * hh)
  for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
    const nx = x / hw, ny = y / hh
    const edge = Math.min(nx, 1 - nx, ny * 1.4, (1 - ny) * 1.4)
    const cont = fbm(nx * 3.2, ny * 3.2 * (hh / hw) * 2, s, 3)
    const detail = fbm(nx * 11, ny * 11 * (hh / hw) * 2, s + 50, 4)
    hf[y * hw + x] = cont * 0.75 + detail * 0.45 + Math.min(0.3, edge * 1.6) - 0.2
  }
  const sorted = Float32Array.from(hf).sort()
  const level = sorted[Math.floor(sorted.length * 0.7)]
  const land = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = Math.min(hw - 1.001, x / 2), fy = Math.min(hh - 1.001, y / 2)
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0
    const a = hf[y0 * hw + x0], b = hf[y0 * hw + x0 + 1], c = hf[(y0 + 1) * hw + x0], d = hf[(y0 + 1) * hw + x0 + 1]
    const v = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty + (valueNoise(x / 4, y / 4, s + 9) - 0.5) * 0.06
    if (v >= level) land[y * w + x] = 1
  }
  return prepareWorld('random', 'Random World', w, h, land, (y) => 75 - (y / h) * 130)
}
