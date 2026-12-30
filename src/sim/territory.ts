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
function refreshEdge(s: GameState, w: World, p: number, x: number, y: number) {
  const o = s.owner, W = w.w
  const v = o[p]
  if (!v) return
  const edge = x === 0 || y === 0 || x === W - 1 || y === w.h - 1 || o[p - 1] !== v || o[p + 1] !== v || o[p - W] !== v || o[p + W] !== v
  const inList = s.edgePos[p] >= 0
  if (edge === inList) return
  const e = s.empires[v - 1]
  if (edge) { s.edgePos[p] = e.edge.length; e.edge.push(p) }
  else listRemove(s, e, p)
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
  refreshEdge(s, w, p, x, y)
  if (x > 0) refreshEdge(s, w, p - 1, x - 1, y)
  if (x < w.w - 1) refreshEdge(s, w, p + 1, x + 1, y)
  if (y > 0) refreshEdge(s, w, p - w.w, x, y - 1)
  if (y < w.h - 1) refreshEdge(s, w, p + w.w, x, y + 1)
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
  for (let p = 0; p < s.owner.length; p++) if (s.owner[p]) refreshEdge(s, w, p, p % w.w, (p / w.w) | 0)
}

export const inBounds = (w: World, x: number, y: number) => x >= 0 && y >= 0 && x < w.w && y < w.h

const offs = new Int32Array(8)
let offsW = 0
/** Index offsets of the 8 neighbours, in N8 order (the first four are N4). */
export function off8(W: number): Int32Array {
  if (offsW !== W) { offsW = W; N8.forEach(([dx, dy], k) => { offs[k] = dy * W + dx }) }
  return offs
}
/** Pixels off the map's rim: all their neighbours exist, so hot loops can skip bounds checks. */
export const inner = (w: World, p: number) => { const x = p % w.w; return x > 0 && x < w.w - 1 && p >= w.w && p < w.w * (w.h - 1) }
/** Is neighbour k of p on the map? */
export const inside = (w: World, p: number, k: number) => inBounds(w, (p % w.w) + N8[k][0], ((p / w.w) | 0) + N8[k][1])

/** True if any 8-neighbour of p belongs to `val`. */
export function touches(s: GameState, w: World, p: number, val: number): boolean {
  const off = off8(w.w), safe = inner(w, p)
  for (let k = 0; k < 8; k++) if ((safe || inside(w, p, k)) && s.owner[p + off[k]] === val) return true
  return false
}

export function isCoastal(w: World, x: number, y: number): boolean {
  if (x <= 0 || y <= 0 || x >= w.w - 1 || y >= w.h - 1) return true
  const p = y * w.w + x
  return !w.land[p + 1] || !w.land[p - 1] || !w.land[p + w.w] || !w.land[p - w.w]
}
