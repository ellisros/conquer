import { fbm, valueNoise } from './noise'
import { prepareWorld } from './world'
import { mulberry32 } from '../sim/rng'

export const WORLD_W = 2064
export const WORLD_H = 1090

/** Each shape bends the same noise: `bias` is added to the height at (x, y) in -1..1, `sea` is the share under water. */
interface Shape { name: string; sea: number; freq?: number; detail?: number; bias: (x: number, y: number, n: (fx: number, fy: number) => number) => number }
const ell = (x: number, y: number, rx: number, ry: number) => Math.hypot(x / rx, y / ry)
export const SHAPES: Record<string, Shape> = {
  random: { name: 'Random World', sea: 0.7, bias: (x, y) => Math.min(0.3, Math.min(1 - Math.abs(x), (1 - Math.abs(y)) * 1.4) * 0.8) },
  pangaea: { name: 'Pangaea', sea: 0.62, freq: 5, detail: 1, bias: (x, y) => 0.85 - ell(x, y, 0.8, 0.85) * 1.1 },
  archipelago: { name: 'Archipelago', sea: 0.74, freq: 15, detail: 0.8, bias: (x, y) => Math.min(0.12, Math.min(1 - Math.abs(x), 1 - Math.abs(y)) * 0.8) },
  twin: { name: 'Twin Continents', sea: 0.66, freq: 6, detail: 1, bias: (x, y) => 0.7 - Math.min(ell(x + 0.52, y, 0.42, 0.85), ell(x - 0.52, y, 0.42, 0.85)) * 0.9 - (Math.abs(x) < 0.07 ? 0.6 : 0) },
  ring: { name: 'The Ring', sea: 0.68, freq: 6, detail: 0.9, bias: (x, y) => 0.6 - Math.abs(ell(x, y, 0.85, 0.85) - 0.68) * 3.2 },
  lakes: { name: 'Lakelands', sea: 0.42, freq: 6, detail: 0.6, bias: (x, y) => Math.min(0.25, Math.min(1 - Math.abs(x), 1 - Math.abs(y)) * 2) - 0.1 },
  // Inlets: bands of sharp ridged noise cut into one big landmass.
  fjords: { name: 'Fjords', sea: 0.6, freq: 5, detail: 0.7, bias: (x, y, n) => 0.75 - ell(x, y, 0.95, 0.95) * 0.75 - Math.max(0, 0.09 - Math.abs(n(7, 5) - 0.5)) * 9 },
}

/** Seeded world at full resolution. */
export function generateWorld(seed: number, id = 'random', w = WORLD_W, h = WORLD_H) {
  const shape = SHAPES[id] ?? SHAPES.random
  const rnd = mulberry32(seed >>> 0)
  const s = Math.floor(rnd() * 1e6)
  // Height field at half resolution, upsampled with extra coastline detail.
  const hw = w >> 1, hh = h >> 1
  const hf = new Float32Array(hw * hh)
  for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
    const nx = x / hw, ny = y / hh
    const f = shape.freq ?? 3.2
    // The first world shape stretches its noise sideways; saved games depend on it.
    const ay = (hh / hw) * (id === 'random' ? 2 : 1)
    const cont = fbm(nx * f, ny * f * ay, s, 3)
    const detail = fbm(nx * 11, ny * 11 * ay, s + 50, 4)
    hf[y * hw + x] = cont * 0.75 + detail * (shape.detail ?? 0.45) + shape.bias(nx * 2 - 1, ny * 2 - 1, (a, b) => fbm(nx * a, ny * b, s + 99, 2))
  }
  const sorted = Float32Array.from(hf).sort()
  const level = sorted[Math.floor(sorted.length * shape.sea)]
  const land = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = Math.min(hw - 1.001, x / 2), fy = Math.min(hh - 1.001, y / 2)
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0
    const a = hf[y0 * hw + x0], b = hf[y0 * hw + x0 + 1], c = hf[(y0 + 1) * hw + x0], d = hf[(y0 + 1) * hw + x0 + 1]
    const v = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty + (valueNoise(x / 4, y / 4, s + 9) - 0.5) * 0.06
    if (v >= level) land[y * w + x] = 1
  }
  return prepareWorld(id, shape.name, w, h, land, (y) => 75 - (y / h) * 130)
}
