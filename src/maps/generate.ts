import { Delaunay } from 'd3-delaunay'
import { buildMap } from './build'
import type { MapData } from './types'
import { mulberry32 } from '../sim/rng'

function hash(x: number, y: number, s: number): number {
  let h = (x * 374761393 + y * 668265263 + s * 144665) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function valueNoise(x: number, y: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y)
  const fx = x - xi, fy = y - yi
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy)
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

function fbm(x: number, y: number, s: number): number {
  let sum = 0, amp = 0.5, f = 1
  for (let o = 0; o < 5; o++) { sum += amp * valueNoise(x * f, y * f, s + o * 17); amp *= 0.5; f *= 2 }
  return sum
}

const SYL = ['an', 'bar', 'cor', 'dal', 'el', 'fen', 'gor', 'hal', 'is', 'jor', 'kar', 'lun', 'mor', 'nor', 'or', 'pel', 'qua', 'ran', 'sel', 'tor', 'ul', 'var', 'wen', 'xan', 'yor', 'zul']
const END = ['ia', 'land', 'stan', 'mark', 'ora', 'ar', 'ova', 'heim', 'gard', 'esh']

/** Deterministic procedural world: noise continents split into organic, domain-warped Voronoi territories. */
export function generateWorld(seed: number, w = 440, h = 230, targetTerritories = 70): MapData {
  const rnd = mulberry32(seed >>> 0)
  const s = Math.floor(rnd() * 1e6)
  const land = new Uint8Array(w * h)
  const heights = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = x / w, ny = y / h
    const edge = Math.min(nx, 1 - nx, ny * 1.15, (1 - ny) * 1.15)
    heights[y * w + x] = fbm(nx * 4.2, ny * 4.2 * (h / w) * 2, s) + Math.min(0.28, edge * 1.3) - 0.2
  }
  // Pick the sea level that yields ~40% land.
  const sorted = Float32Array.from(heights).sort()
  const level = sorted[Math.floor(sorted.length * 0.6)]
  const landCells: number[] = []
  for (let i = 0; i < heights.length; i++) if (heights[i] >= level) { land[i] = 1; landCells.push(i) }

  // Best-candidate seeding for evenly spread but irregular territories.
  const k = Math.min(targetTerritories, Math.max(6, Math.floor(landCells.length / 450)))
  const seeds: [number, number][] = []
  for (let i = 0; i < k; i++) {
    let bestP: [number, number] = [0, 0], bestD = -1
    for (let c = 0; c < 12; c++) {
      const cell = landCells[Math.floor(rnd() * landCells.length)]
      const p: [number, number] = [cell % w, (cell / w) | 0]
      let d = Infinity
      for (const q of seeds) d = Math.min(d, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2)
      if (d > bestD) { bestD = d; bestP = p }
    }
    seeds.push(bestP)
  }
  const del = Delaunay.from(seeds)
  const grid = new Uint16Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    if (!land[i]) continue
    const wx = (fbm(x / 14, y / 14, s + 101) - 0.5) * 22
    const wy = (fbm(x / 14, y / 14, s + 202) - 0.5) * 22
    grid[i] = del.find(x + wx, y + wy) + 1
  }

  // Detach small fragments and tiny territories into whichever neighbour surrounds them.
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  const label = new Int32Array(w * h).fill(-1)
  const comps: { t: number; cells: number[] }[] = []
  for (let st = 0; st < grid.length; st++) {
    if (!grid[st] || label[st] >= 0) continue
    const t = grid[st], cells: number[] = [], stack = [st]
    label[st] = comps.length
    while (stack.length) {
      const i = stack.pop()!
      cells.push(i)
      const x = i % w, y = (i / w) | 0
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const j = ny * w + nx
        if (grid[j] === t && label[j] < 0) { label[j] = comps.length; stack.push(j) }
      }
    }
    comps.push({ t, cells })
  }
  const biggest = new Map<number, number>()
  for (const c of comps) biggest.set(c.t, Math.max(biggest.get(c.t) ?? 0, c.cells.length))
  for (const c of comps) {
    if (c.cells.length >= 40 && c.cells.length === biggest.get(c.t)) continue
    if (c.cells.length >= 40) continue // keep sizeable secondary islands as part of their territory
    for (const i of c.cells) {
      const x = i % w, y = (i / w) | 0
      const votes = new Map<number, number>()
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const v = grid[ny * w + nx]
        if (v && v !== c.t) votes.set(v, (votes.get(v) ?? 0) + 1)
      }
      grid[i] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
    }
  }

  // Compact ids and name them.
  const remap = new Map<number, number>()
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i]
    if (!v) continue
    if (!remap.has(v)) remap.set(v, remap.size + 1)
    grid[i] = remap.get(v)!
  }
  const used = new Set<string>()
  const names: string[] = []
  for (let i = 0; i < remap.size; i++) {
    let nm = ''
    do {
      const a = SYL[Math.floor(rnd() * SYL.length)], b = SYL[Math.floor(rnd() * SYL.length)], e = END[Math.floor(rnd() * END.length)]
      nm = (a + b + e).replace(/^./, (c) => c.toUpperCase())
    } while (used.has(nm))
    used.add(nm); names.push(nm)
  }
  return buildMap('random', 'Random World', w, h, grid, names)
}
