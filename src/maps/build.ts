import type { Link, MapData, MapRaw, MapTerritory } from './types'

export function decodeRle(raw: MapRaw): Uint16Array {
  const grid = new Uint16Array(raw.w * raw.h)
  let p = 0
  for (let i = 0; i < raw.rle.length; i += 2) {
    grid.fill(raw.rle[i], p, p + raw.rle[i + 1])
    p += raw.rle[i + 1]
  }
  return grid
}

const D8 = [[1, 0], [0, 1], [1, 1], [-1, 1]]

/** Derives everything the game needs from a territory grid: neighbours (land + sea), label anchors, cell lists. */
export function buildMap(id: string, name: string, w: number, h: number, grid: Uint16Array, names: string[]): MapData {
  const n = names.length
  const land = new Array<Set<number>>(n)
  for (let i = 0; i < n; i++) land[i] = new Set()
  const counts = new Int32Array(n)
  const coast: number[][] = Array.from({ length: n }, () => [])

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const v = grid[i]
      if (!v) continue
      counts[v - 1]++
      let isCoast = x === 0 || y === 0 || x === w - 1 || y === h - 1
      if (!isCoast) isCoast = !grid[i - 1] || !grid[i + 1] || !grid[i - w] || !grid[i + w]
      if (isCoast) coast[v - 1].push(i)
      for (const [dx, dy] of D8) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny >= h || nx >= w) continue
        const u = grid[ny * w + nx]
        if (u && u !== v) { land[v - 1].add(u - 1); land[u - 1].add(v - 1) }
      }
    }
  }

  const cellsOf = Array.from({ length: n }, (_, i) => new Int32Array(counts[i]))
  const fill = new Int32Array(n)
  for (let i = 0; i < grid.length; i++) if (grid[i]) cellsOf[grid[i] - 1][fill[grid[i] - 1]++] = i

  // Label anchors: centroid of the largest 4-connected landmass, snapped to a real cell.
  const seen = new Uint8Array(grid.length)
  const best: { size: number; cells: number[]; minx: number; maxx: number }[] = Array.from({ length: n }, () => ({ size: 0, cells: [], minx: 0, maxx: 0 }))
  const stack: number[] = []
  for (let s = 0; s < grid.length; s++) {
    if (!grid[s] || seen[s]) continue
    const t = grid[s]
    const cells: number[] = []
    let minx = w, maxx = 0
    stack.push(s); seen[s] = 1
    while (stack.length) {
      const i = stack.pop()!
      cells.push(i)
      const x = i % w
      if (x < minx) minx = x
      if (x > maxx) maxx = x
      if (x > 0 && grid[i - 1] === t && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1) }
      if (x < w - 1 && grid[i + 1] === t && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1) }
      if (i >= w && grid[i - w] === t && !seen[i - w]) { seen[i - w] = 1; stack.push(i - w) }
      if (i + w < grid.length && grid[i + w] === t && !seen[i + w]) { seen[i + w] = 1; stack.push(i + w) }
    }
    if (cells.length > best[t - 1].size) best[t - 1] = { size: cells.length, cells, minx, maxx }
  }

  // Sea links: coast cells of different territories within reach across water.
  const R = Math.max(4, Math.round(w * 0.018))
  const bw = Math.ceil(w / R), bh = Math.ceil(h / R)
  const buckets: number[][] = Array.from({ length: bw * bh }, () => [])
  for (let t = 0; t < n; t++) for (let k = 0; k < coast[t].length; k += 2) {
    const i = coast[t][k]
    buckets[((i / w / R) | 0) * bw + (((i % w) / R) | 0)].push(i)
  }
  const sea: Set<number>[] = Array.from({ length: n }, () => new Set())
  for (let b = 0; b < buckets.length; b++) {
    const bx = b % bw, by = (b / bw) | 0
    for (const i of buckets[b]) {
      const x = i % w, y = (i / w) | 0
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const cx = bx + ox, cy = by + oy
        if (cx < 0 || cy < 0 || cx >= bw || cy >= bh) continue
        for (const j of buckets[cy * bw + cx]) {
          const a = grid[i] - 1, c = grid[j] - 1
          if (a >= c || land[a].has(c) || sea[a].has(c)) continue
          const dx = (j % w) - x, dy = ((j / w) | 0) - y
          if (dx * dx + dy * dy <= R * R) { sea[a].add(c); sea[c].add(a) }
        }
      }
    }
  }

  // Connect any isolated landmass group to its nearest neighbour group so the whole map is reachable.
  const comp = Array.from({ length: n }, (_, i) => i)
  const find = (a: number): number => (comp[a] === a ? a : (comp[a] = find(comp[a])))
  for (let a = 0; a < n; a++) for (const b of [...land[a], ...sea[a]]) comp[find(a)] = find(b)
  for (;;) {
    const groups = new Map<number, number[]>()
    for (let a = 0; a < n; a++) { const r = find(a); (groups.get(r) ?? groups.set(r, []).get(r)!).push(a) }
    if (groups.size <= 1) break
    const smallest = [...groups.values()].sort((p, q) => p.length - q.length)[0]
    let bestD = Infinity, ba = -1, bb = -1
    const inSmall = new Set(smallest)
    for (const a of smallest) {
      const ca = best[a].cells[0] ?? cellsOf[a][0]
      if (ca === undefined) continue
      const ax = ca % w, ay = (ca / w) | 0
      for (let b = 0; b < n; b++) {
        if (inSmall.has(b)) continue
        for (let k = 0; k < coast[b].length; k += 3) {
          const j = coast[b][k]
          const d = ((j % w) - ax) ** 2 + (((j / w) | 0) - ay) ** 2
          if (d < bestD) { bestD = d; ba = a; bb = b }
        }
      }
    }
    if (ba < 0) break
    sea[ba].add(bb); sea[bb].add(ba)
    comp[find(ba)] = find(bb)
  }

  const territories: MapTerritory[] = names.map((nm, t) => {
    const b = best[t]
    let cx = 0, cy = 0
    for (const i of b.cells) { cx += i % w; cy += (i / w) | 0 }
    cx /= Math.max(1, b.size); cy /= Math.max(1, b.size)
    let snap = b.cells[0] ?? 0, sd = Infinity
    for (const i of b.cells) {
      const d = ((i % w) - cx) ** 2 + (((i / w) | 0) - cy) ** 2
      if (d < sd) { sd = d; snap = i }
    }
    const neighbours: Link[] = [
      ...[...land[t]].map((id) => ({ id, sea: false })),
      ...[...sea[t]].filter((id) => !land[t].has(id)).map((id) => ({ id, sea: true })),
    ]
    return { id: t, name: nm, cells: counts[t], weight: counts[t] ** 0.5, cx: (snap % w) + 0.5, cy: ((snap / w) | 0) + 0.5, labelW: b.maxx - b.minx + 1, neighbours }
  })

  let landCells = 0
  for (const c of counts) landCells += c
  return { id, name, w, h, grid, territories, cellsOf, landCells, totalWeight: territories.reduce((a, t) => a + t.weight, 0) }
}

export function buildFromRaw(raw: MapRaw): MapData {
  return buildMap(raw.id, raw.name, raw.w, raw.h, decodeRle(raw), raw.names)
}
