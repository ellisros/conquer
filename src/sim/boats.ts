import type { World } from '../world/types'
import { NAV_CELL } from '../world/types'
import { startAttack, type ActionResult } from './attacks'
import { B } from './balance'
import { oceanCellNear } from './buildings'
import { pactWith } from './diplomacy'
import { pushEvent } from './events'
import { hasRule } from './nation'
import { astar, simplify } from './path'
import { inBounds, isCoastal, setOwner } from './territory'
import { moveAlong } from './trade'
import type { Boat, GameState } from './types'

export const boatLimit = (s: GameState, id: number) => B.BOATS_BASE + s.empires[id].counts.port + Math.floor(s.empires[id].mods.boats)

/** Landmass ids this empire holds land on (sampled from its border). */
export function ownMasses(s: GameState, w: World, id: number): Set<number> {
  const e = s.empires[id]
  const out = new Set<number>()
  const stride = Math.max(1, Math.floor(e.edge.length / 1500))
  for (let i = 0; i < e.edge.length; i += stride) out.add(w.mass[e.edge[i]])
  return out
}

/** Coastal pixel owned by `val` (empire id + 1, 0 = unclaimed) nearest (x, y), with open sea beside it. */
function coastOf(s: GameState, w: World, val: number, x: number, y: number, r: number): number {
  let best = -1, bd = Infinity
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const nx = x + dx, ny = y + dy
    const d = dx * dx + dy * dy
    if (d >= bd || !inBounds(w, nx, ny)) continue
    const p = ny * w.w + nx
    if (w.land[p] && s.owner[p] === val && isCoastal(w, nx, ny) && oceanCellNear(w, nx, ny) >= 0) { bd = d; best = p }
  }
  return best
}

/** Sends troops by sea to land near (tx, ty) and attack whoever holds it. */
export function launchBoat(s: GameState, w: World, id: number, tx: number, ty: number, troops: number): ActionResult {
  const e = s.empires[id]
  if (s.over || !e.alive) return { ok: false, reason: 'Match is over' }
  if (hasRule(s, 'noBoats')) return { ok: false, reason: 'Troop boats are disabled in this match' }
  if (!inBounds(w, tx, ty) || !w.land[ty * w.w + tx]) return { ok: false, reason: 'Pick land to invade' }
  const val = s.owner[ty * w.w + tx]
  if (val === id + 1) return { ok: false, reason: 'That is your own land' }
  const pact = val ? pactWith(s, id, val - 1) : undefined
  if (pact) return { ok: false, reason: `Peace treaty with ${s.empires[val - 1].name} (${Math.ceil(pact.until - s.time)} s left)` }
  if (s.boats.filter((b) => b.owner === id).length >= boatLimit(s, id)) return { ok: false, reason: `All ${boatLimit(s, id)} boats are at sea (ports add more)` }
  troops = Math.min(troops, e.troops)
  if (troops < B.BOAT_MIN) return { ok: false, reason: `A boat needs at least ${B.BOAT_MIN} troops` }
  const land = coastOf(s, w, val, tx, ty, 40)
  if (land < 0) return { ok: false, reason: 'No beach to land on near there' }
  const lx = land % w.w, ly = (land / w.w) | 0
  // Depart from our coast nearest the landing.
  let from = -1, fd = Infinity
  const stride = Math.max(1, Math.floor(e.edge.length / 4000))
  for (let i = 0; i < e.edge.length; i += stride) {
    const p = e.edge[i]
    const x = p % w.w, y = (p / w.w) | 0
    const d = (x - lx) ** 2 + (y - ly) ** 2
    if (d < fd && isCoastal(w, x, y) && oceanCellNear(w, x, y) >= 0) { fd = d; from = p }
  }
  if (from < 0) return { ok: false, reason: 'You have no coast to sail from' }
  const fx = from % w.w, fy = (from / w.w) | 0
  const c0 = oceanCellNear(w, fx, fy), c1 = oceanCellNear(w, lx, ly)
  const path = w.nav[c0] === w.nav[c1] ? astar(w.navW, w.navH, c0, c1, (c) => w.nav[c] > 0, 90000) : null
  if (!path) return { ok: false, reason: 'No sea route there' }
  let route = [fx, fy]
  for (const c of path) route.push((c % w.navW) * NAV_CELL + NAV_CELL / 2, ((c / w.navW) | 0) * NAV_CELL + NAV_CELL / 2)
  route.push(lx, ly)
  route = simplify(route, 2)
  let len = 0
  for (let i = 2; i < route.length; i += 2) len += Math.hypot(route[i] - route[i - 2], route[i + 1] - route[i - 1])
  e.troops -= troops
  const b: Boat = { id: s.nextId++, owner: id, target: val - 1, troops, route, len, dist: 0, x: fx, y: fy, angle: 0, lx, ly }
  moveAlong(b)
  s.boats.push(b)
  pushEvent(s, 'boat', id, val - 1, Math.round(troops))
  return { ok: true }
}

export function stepBoats(s: GameState, w: World, dt: number) {
  for (const b of [...s.boats]) {
    b.dist += B.BOAT_SPEED * s.empires[b.owner].mods.sail * dt
    if (b.dist < b.len) { moveAlong(b); continue }
    s.boats.splice(s.boats.indexOf(b), 1)
    const e = s.empires[b.owner]
    if (!e.alive) continue
    const p = b.ly * w.w + b.lx
    const holder = s.owner[p] - 1
    e.troops += b.troops
    if (holder === b.owner) continue // our land already: troops walk home
    // Storm the beach, then fight inland like any front.
    setOwner(s, w, p, b.owner + 1)
    const r = startAttack(s, w, b.owner, holder, b.troops)
    e.landings++
    pushEvent(s, 'landed', b.owner, holder, Math.round(b.troops), b.lx, b.ly)
    void r
  }
}
