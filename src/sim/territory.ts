import type { World } from '../world/types'
import type { Empire, GameState } from './types'

export const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]]
export const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]

function listRemove(s: GameState, e: Empire, p: number) {
  const pos = s.edgePos[p]
  if (pos < 0) return
  const last = e.edge.pop()!
  if (last !== p) { e.edge[pos] = last; s.edgePos[last] = pos }
  s.edgePos[p] = -1
}

/** Keeps `edge` lists in sync: an owned pixel is an edge if any 4-neighbour has another owner. */
function refreshEdge(s: GameState, w: World, p: number) {
  const v = s.owner[p]
  if (!v) return
  const x = p % w.w, y = (p / w.w) | 0
  let edge = x === 0 || y === 0 || x === w.w - 1 || y === w.h - 1
  if (!edge) edge = s.owner[p - 1] !== v || s.owner[p + 1] !== v || s.owner[p - w.w] !== v || s.owner[p + w.w] !== v
  const e = s.empires[v - 1]
  const inList = s.edgePos[p] >= 0
  if (edge && !inList) { s.edgePos[p] = e.edge.length; e.edge.push(p) }
  else if (!edge && inList) listRemove(s, e, p)
}

/** The only way ownership changes. `val` is empire id + 1, or 0 for unclaimed. */
export function setOwner(s: GameState, w: World, p: number, val: number) {
  const old = s.owner[p]
  if (old === val) return
  const x = p % w.w, y = (p / w.w) | 0
  if (old) {
    const e = s.empires[old - 1]
    listRemove(s, e, p)
    e.pixels--; e.sx -= x; e.sy -= y
  }
  s.owner[p] = val
  if (val) { const e = s.empires[val - 1]; e.pixels++; e.sx += x; e.sy += y }
  refreshEdge(s, w, p)
  if (x > 0) refreshEdge(s, w, p - 1)
  if (x < w.w - 1) refreshEdge(s, w, p + 1)
  if (y > 0) refreshEdge(s, w, p - w.w)
  if (y < w.h - 1) refreshEdge(s, w, p + w.w)
  s.changed.push(p)
  if (s.changed.length > 600000) { s.changed.length = 0; s.fullRepaint = true }
}

/** Rebuilds edge lists and counters from the owner array (used after loading a save). */
export function rebuildTerritory(s: GameState, w: World) {
  s.edgePos.fill(-1)
  for (const e of s.empires) { e.edge = []; e.pixels = 0; e.sx = 0; e.sy = 0 }
  for (let p = 0; p < s.owner.length; p++) {
    const v = s.owner[p]
    if (!v) continue
    const e = s.empires[v - 1]
    e.pixels++; e.sx += p % w.w; e.sy += (p / w.w) | 0
  }
  for (let p = 0; p < s.owner.length; p++) if (s.owner[p]) refreshEdge(s, w, p)
}

export const inBounds = (w: World, x: number, y: number) => x >= 0 && y >= 0 && x < w.w && y < w.h

/** True if any 8-neighbour of p belongs to `val`. */
export function touches(s: GameState, w: World, p: number, val: number): boolean {
  const x = p % w.w, y = (p / w.w) | 0
  for (const [dx, dy] of N8) {
    const nx = x + dx, ny = y + dy
    if (inBounds(w, nx, ny) && s.owner[ny * w.w + nx] === val) return true
  }
  return false
}

export function isCoastal(w: World, x: number, y: number): boolean {
  for (const [dx, dy] of N4) {
    const nx = x + dx, ny = y + dy
    if (!inBounds(w, nx, ny) || !w.land[ny * w.w + nx]) return true
  }
  return false
}
