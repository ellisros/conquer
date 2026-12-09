// Rasterises Natural Earth land (world-atlas 50m) to pixel land masks using a Miller projection.
// Output: src/data/worlds/<id>.json { id, name, w, h, rawTop, rawPerPx, rle }
// rle = alternating run lengths starting with WATER, row-major.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as d3 from 'd3-geo'
import { feature } from 'topojson-client'

const require = createRequire(import.meta.url)
const topo = JSON.parse(readFileSync(require.resolve('world-atlas/land-50m.json'), 'utf8'))
const land = (feature(topo, topo.objects.land) as unknown as { features: unknown[] }).features

const rawY = (latDeg: number) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (latDeg * Math.PI) / 180))

interface Def { id: string; name: string; lon0: number; lon1: number; latTop: number; latBottom?: number; w: number; h?: number }

const DEFS: Def[] = [
  { id: 'earth', name: 'Earth', lon0: -180, lon1: 180, latTop: 84, w: 2064, h: 1090 },
  { id: 'europe', name: 'Europe', lon0: -25, lon1: 50, latTop: 72, latBottom: 34, w: 1500 },
  { id: 'north-america', name: 'North America', lon0: -170, lon1: -50, latTop: 83, latBottom: 6, w: 1500 },
  { id: 'asia', name: 'Asia', lon0: 25, lon1: 165, latTop: 78, latBottom: -11, w: 1800 },
]

type Ring = [number, number][]

function ringsOf(path: d3.GeoPath, f: unknown): Ring[] {
  const out: Ring[] = []
  let cur: Ring = []
  const ctx = {
    moveTo: (x: number, y: number) => { cur = [[x, y]]; out.push(cur) },
    lineTo: (x: number, y: number) => { cur.push([x, y]) },
    closePath: () => {}, arc: () => {}, rect: () => {}, bezierCurveTo: () => {}, quadraticCurveTo: () => {},
  }
  path.context(ctx as unknown as CanvasRenderingContext2D)
  path(f as d3.GeoPermissibleObjects)
  return out
}

function fillRings(rings: Ring[], w: number, h: number, mask: Uint8Array) {
  const ex: number[] = [], ey: number[] = [], ex2: number[] = [], ey2: number[] = []
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length]
    if (a[1] === b[1]) continue
    ex.push(a[0]); ey.push(a[1]); ex2.push(b[0]); ey2.push(b[1])
  }
  // Bucket edges by the rows they cross.
  const rows: number[][] = Array.from({ length: h }, () => [])
  for (let i = 0; i < ex.length; i++) {
    const y0 = Math.min(ey[i], ey2[i]), y1 = Math.max(ey[i], ey2[i])
    for (let y = Math.max(0, Math.floor(y0 - 0.5)); y <= Math.min(h - 1, Math.ceil(y1 - 0.5)); y++) {
      const yc = y + 0.5
      if (y0 <= yc && yc < y1) rows[y].push(i)
    }
  }
  for (let y = 0; y < h; y++) {
    const yc = y + 0.5
    const xs = rows[y].map((i) => ex[i] + ((yc - ey[i]) * (ex2[i] - ex[i])) / (ey2[i] - ey[i])).sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.ceil(xs[k] - 0.5)), x1 = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5))
      for (let x = x0; x <= x1; x++) mask[y * w + x] = 1
    }
  }
}

mkdirSync('src/data/worlds', { recursive: true })
for (const d of DEFS) {
  const scale = d.w / (((d.lon1 - d.lon0) * Math.PI) / 180)
  const top = rawY(d.latTop)
  const h = d.h ?? Math.round(scale * (top - rawY(d.latBottom!)))
  const proj = d3
    .geoProjection((l, p) => [l, 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * p))])
    .scale(scale)
    .translate([-scale * ((d.lon0 * Math.PI) / 180), scale * top])
    .clipExtent([[0, 0], [d.w, h]])
  const path = d3.geoPath(proj)
  const mask = new Uint8Array(d.w * h)
  for (const f of land) fillRings(ringsOf(path, f), d.w, h, mask)

  const rle: number[] = []
  let cur = 0, run = 0
  for (const v of mask) {
    if (v === cur) run++
    else { rle.push(run); cur = v; run = 1 }
  }
  rle.push(run)
  let landPx = 0
  for (const v of mask) landPx += v
  writeFileSync(`src/data/worlds/${d.id}.json`, JSON.stringify({ id: d.id, name: d.name, w: d.w, h, rawTop: top, rawPerPx: 1 / scale, rle }))
  console.log(d.id, `${d.w}x${h}`, 'land px', landPx, 'runs', rle.length)
}
