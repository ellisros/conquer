import type { World } from '../world/types'
import { B } from './balance'
import { astar, simplify } from './path'
import { RAILED, type Building, type GameState, type Rail } from './types'

const CELL = 4

/** Owned land pixel nearest a grid cell's centre, or -1: ragged borders must not cut a route. */
function anchorIn(s: GameState, w: World, owner: number, gw: number, c: number): number {
  const cx = (c % gw) * CELL, cy = ((c / gw) | 0) * CELL
  let best = -1, bd = 1e9
  for (let dy = 0; dy < CELL; dy++) for (let dx = 0; dx < CELL; dx++) {
    const x = cx + dx, y = cy + dy
    if (x >= w.w || y >= w.h) continue
    const p = y * w.w + x
    if (w.land[p] !== 1 || s.owner[p] !== owner + 1) continue
    const d = (dx - 1.5) ** 2 + (dy - 1.5) ** 2
    if (d < bd) { bd = d; best = p }
  }
  return best
}

function railPath(s: GameState, w: World, owner: number, a: Building, b: Building): number[] | null {
  const gw = Math.ceil(w.w / CELL), gh = Math.ceil(w.h / CELL)
  const cell = (x: number, y: number) => ((y / CELL) | 0) * gw + ((x / CELL) | 0)
  const path = astar(gw, gh, cell(a.x, a.y), cell(b.x, b.y), (c) => anchorIn(s, w, owner, gw, c) >= 0, 40000)
  if (!path) return null
  const pts: number[] = [a.x, a.y]
  for (const c of path.slice(1, -1)) { const p = anchorIn(s, w, owner, gw, c); pts.push(p % w.w, (p / w.w) | 0) }
  pts.push(b.x, b.y)
  return simplify(pts, 1.2)
}

const linked = (s: GameState, a: number, b: number) => s.rails.some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a))
const links = (s: GameState, id: number) => s.rails.reduce((n, r) => n + (r.a === id || r.b === id ? 1 : 0), 0)

/** Factories extend track to nearby infrastructure; new infrastructure joins the nearest factory. */
export function connectRails(s: GameState, w: World, b: Building) {
  const mine = s.buildings.filter((o) => o.owner === b.owner && o !== b && RAILED.has(o.type))
  const dist = (o: Building) => Math.hypot(o.x - b.x, o.y - b.y)
  let targets: Building[]
  if (b.type === 'factory') {
    targets = mine.filter((o) => dist(o) <= B.RAIL_RANGE && !linked(s, b.id, o.id)).sort((p, q) => dist(p) - dist(q)).slice(0, 3)
  } else {
    targets = mine.filter((o) => o.type === 'factory' && dist(o) <= B.RAIL_RANGE && links(s, o.id) < 5).sort((p, q) => dist(p) - dist(q)).slice(0, 1)
  }
  for (const t of targets) {
    const pts = railPath(s, w, b.owner, b, t)
    if (!pts) continue
    let len = 0
    for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])
    const r: Rail = { id: s.nextId++, owner: b.owner, a: b.id, b: t.id, pts, len, t0: s.time, dur: Math.max(3, len / B.RAIL_SPEED), broken: false }
    s.rails.push(r)
  }
}

/** Marks tracks cut when enemy troops take land under them; counts finished, intact links per empire. */
export function stepRails(s: GameState, w: World, checkBroken: boolean) {
  if (checkBroken) {
    for (const r of s.rails) {
      let broken = false
      for (let i = 0; i < r.pts.length && !broken; i += 2) {
        const x = Math.round(r.pts[i]), y = Math.round(r.pts[i + 1])
        if (s.owner[y * w.w + x] !== r.owner + 1) broken = true
      }
      r.broken = broken
    }
  }
  const count = new Array(s.empires.length).fill(0)
  for (const r of s.rails) if (!r.broken && s.time >= r.t0 + r.dur) count[r.owner]++
  for (const e of s.empires) e.railBoost = Math.min(B.RAIL_MAX, count[e.id] * B.RAIL_PER_LINK) * e.mods.rail
}
