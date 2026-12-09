// Rasterises Natural Earth country polygons (world-atlas 50m) onto pixel grids.
// Output: src/data/maps/<id>.json  { id, name, w, h, names[], rle[] }
// rle = flat [value, run, value, run...] row-major, value = territory index + 1, 0 = water.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as d3 from 'd3-geo'
import { feature } from 'topojson-client'

const require = createRequire(import.meta.url)
const topo = JSON.parse(readFileSync(require.resolve('world-atlas/countries-50m.json'), 'utf8'))
const wc: { ccn3: string; name: { common: string } }[] = JSON.parse(
  readFileSync(require.resolve('world-countries/countries.json'), 'utf8'),
)
const commonName = new Map(wc.map((c) => [c.ccn3, c.name.common]))

type Rings = [number, number][][]
type Box = [number, number, number, number]

interface MapDef {
  id: string
  name: string
  w: number
  h: number
  minCells: number
  projection: () => d3.GeoProjection
  box?: Box // lon0 lat0 lon1 lat1 window to fit; omit for whole world
}

const ring = (b: Box) => d3.geoGraticule().extent([[b[0], b[1]], [b[2], b[3]]]).outline()

const fit = (p: d3.GeoProjection, b: Box, w: number, h: number) => p.fitExtent([[0, 0], [w, h]], ring(b))

const DEFS: MapDef[] = [
  {
    id: 'earth', name: 'Earth', w: 800, h: 316, minCells: 2,
    projection: () => {
      const s = 800 / (2 * Math.PI)
      return d3.geoEquirectangular().scale(s).translate([400, (84 * Math.PI) / 180 * s])
    },
  },
  {
    id: 'europe', name: 'Europe', w: 760, h: 600, minCells: 3,
    projection: () => fit(d3.geoMercator(), [-25, 33, 62, 71.5], 760, 600),
  },
  {
    id: 'north-america', name: 'North America', w: 760, h: 500, minCells: 3,
    projection: () => fit(d3.geoEquirectangular(), [-168, 6, -50, 83], 760, 500),
  },
  {
    id: 'asia', name: 'Asia', w: 840, h: 520, minCells: 3,
    projection: () => fit(d3.geoEquirectangular(), [25, -11, 165, 76], 840, 520),
  },
]

function rasterise(rings: Rings, w: number, h: number, id: number, grid: Uint16Array) {
  const edges: number[] = []
  let ymin = Infinity, ymax = -Infinity
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length]
      if (a[1] === b[1]) continue
      edges.push(a[0], a[1], b[0], b[1])
      ymin = Math.min(ymin, a[1], b[1]); ymax = Math.max(ymax, a[1], b[1])
    }
  }
  if (!edges.length) return
  for (let y = Math.max(0, Math.floor(ymin)); y <= Math.min(h - 1, Math.ceil(ymax)); y++) {
    const yc = y + 0.5
    const xs: number[] = []
    for (let i = 0; i < edges.length; i += 4) {
      const y0 = edges[i + 1], y1 = edges[i + 3]
      if ((y0 <= yc) === (y1 <= yc)) continue
      xs.push(edges[i] + ((yc - y0) * (edges[i + 2] - edges[i])) / (y1 - y0))
    }
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.ceil(xs[k] - 0.5)), x1 = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5))
      for (let x = x0; x <= x1; x++) grid[y * w + x] = id
    }
  }
}

function ringsOf(path: d3.GeoPath, f: unknown): Rings {
  const out: Rings = []
  let cur: [number, number][] = []
  const ctx = {
    moveTo: (x: number, y: number) => { cur = [[x, y]]; out.push(cur) },
    lineTo: (x: number, y: number) => { cur.push([x, y]) },
    closePath: () => {},
    arc: () => {},
    rect: () => {},
    bezierCurveTo: () => {},
    quadraticCurveTo: () => {},
  }
  path.context(ctx as unknown as CanvasRenderingContext2D)
  path(f as d3.GeoPermissibleObjects)
  return out
}

const features = (feature(topo, topo.objects.countries) as unknown as { features: any[] }).features
  .filter((f) => f.id !== '010') // Antarctica

// France: drop overseas departments so the territory is metropolitan France.
for (const f of features) {
  if (f.properties.name === 'France' && f.geometry.type === 'MultiPolygon') {
    f.geometry.coordinates = f.geometry.coordinates.filter((p: number[][][]) => p[0][0][0] > -6 && p[0][0][1] > 41)
  }
}

mkdirSync('src/data/maps', { recursive: true })

for (const def of DEFS) {
  const projection = def.projection().clipExtent([[0, 0], [def.w, def.h]])
  const path = d3.geoPath(projection)
  const grid = new Uint16Array(def.w * def.h)
  const names: string[] = []
  const order = features.map((f) => ({ f, area: d3.geoArea(f) })).sort((a, b) => b.area - a.area)
  for (const { f } of order) {
    const rings = ringsOf(path, f)
    if (!rings.length) continue
    const idx = names.length + 1
    rasterise(rings, def.w, def.h, idx, grid)
    names.push(commonName.get(f.id) ?? f.properties.name)
  }

  // Drop tiny territories: reassign their cells to the most common neighbour, else water.
  const count = new Array(names.length + 1).fill(0)
  for (const v of grid) count[v]++
  const keep = names.map((_, i) => count[i + 1] >= def.minCells)
  for (let i = 0; i < grid.length; i++) {
    const v = grid[i]
    if (!v || keep[v - 1]) continue
    const x = i % def.w, y = (i / def.w) | 0
    const votes = new Map<number, number>()
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= def.w || ny >= def.h) continue
      const nv = grid[ny * def.w + nx]
      if (nv && keep[nv - 1]) votes.set(nv, (votes.get(nv) ?? 0) + 1)
    }
    grid[i] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
  }
  // Compact ids.
  const remap = new Array(names.length + 1).fill(0)
  const finalNames: string[] = []
  names.forEach((n, i) => { if (keep[i]) { finalNames.push(n); remap[i + 1] = finalNames.length } })
  const rle: number[] = []
  let prev = -1, run = 0
  for (const v of grid) {
    const m = remap[v]
    if (m === prev) run++
    else { if (run) rle.push(prev, run); prev = m; run = 1 }
  }
  rle.push(prev, run)
  writeFileSync(`src/data/maps/${def.id}.json`, JSON.stringify({ id: def.id, name: def.name, w: def.w, h: def.h, names: finalNames, rle }))
  console.log(def.id, finalNames.length, 'territories', rle.length / 2, 'runs')
}
