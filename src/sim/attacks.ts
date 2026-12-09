import type { World } from '../world/types'
import { B, captureRate } from './balance'
import { pushEvent } from './events'
import { MinHeap } from './path'
import { draw } from './rng'
import { N4, N8, inBounds, isCoastal, setOwner, touches } from './territory'
import type { Attack, GameState } from './types'

export type ActionResult = { ok: true } | { ok: false; reason: string }

const targetVal = (a: Attack) => a.target + 1

/**
 * Frontier order = chamfer distance from the starting border (orthogonal 1, diagonal 1.41), a nudge
 * for pixels already wrapped by our land (fills notches), a little noise, and an optional pull toward
 * the clicked target. Fronts advance as clean, slightly organic waves instead of scattered pixels.
 */
function pushPixel(s: GameState, w: World, a: Attack, p: number, depth: number) {
  const x = p % w.w, y = (p / w.w) | 0
  const own = a.attacker + 1
  let wrap = 0
  for (const [dx, dy] of N4) {
    const nx = x + dx, ny = y + dy
    if (inBounds(w, nx, ny) && s.owner[ny * w.w + nx] === own) wrap++
  }
  let key = depth - wrap * 0.35 + draw(s) * 0.3
  if (a.fx >= 0) key += B.FOCUS_PULL * Math.hypot(x - a.fx, y - a.fy)
  const prev = a.queued!.get(p)
  if (prev !== undefined && prev <= key + 0.05) return
  a.queued!.set(p, key)
  a.heap!.push(key, p, depth)
}

/** (Re)builds the set of capturable pixels touching the attacker: land borders plus beachheads across water. */
export function seedAttack(s: GameState, w: World, a: Attack) {
  a.heap = new MinHeap(); a.queued = new Map(); a.beach = new Set()
  const e = s.empires[a.attacker]
  const tv = targetVal(a)
  for (const p of e.edge) {
    const x = p % w.w, y = (p / w.w) | 0
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy
      if (!inBounds(w, nx, ny)) continue
      const q = ny * w.w + nx
      if (w.land[q] && s.owner[q] === tv) pushPixel(s, w, a, q, 0)
    }
  }
  if (e.counts.port > 0) {
    const R = B.AMPHIBIOUS_RANGE
    const cand: { p: number; d: number }[] = []
    for (const b of s.buildings) {
      if (b.type !== 'port' || b.owner !== a.attacker) continue
      const home = w.mass[b.y * w.w + b.x]
      for (let y = Math.max(0, b.y - R); y <= Math.min(w.h - 1, b.y + R); y++) for (let x = Math.max(0, b.x - R); x <= Math.min(w.w - 1, b.x + R); x++) {
        const q = y * w.w + x
        if (!w.land[q] || s.owner[q] !== tv || w.mass[q] === home || a.queued.has(q) || !isCoastal(w, x, y)) continue
        const d = Math.hypot(x - b.x, y - b.y)
        if (d <= R) cand.push({ p: q, d: a.fx >= 0 ? Math.hypot(x - a.fx, y - a.fy) : d })
      }
    }
    cand.sort((m, n) => m.d - n.d)
    for (const c of cand.slice(0, 40)) { a.beach.add(c.p); pushPixel(s, w, a, c.p, 0) }
  }
  a.reseedAt = s.time + 4
}

export function startAttack(s: GameState, w: World, attacker: number, target: number, troops: number, fx = -1, fy = -1): ActionResult {
  const e = s.empires[attacker]
  if (s.over) return { ok: false, reason: 'Match is over' }
  if (!e?.alive) return { ok: false, reason: 'Empire destroyed' }
  if (target === attacker) return { ok: false, reason: 'That is your own land' }
  if (target >= 0 && !s.empires[target]?.alive) return { ok: false, reason: 'Empire already destroyed' }
  troops = Math.min(troops, e.troops)
  if (troops < B.MIN_ATTACK) return { ok: false, reason: 'Not enough troops' }

  const existing = s.attacks.find((a) => a.attacker === attacker && a.target === target)
  const a: Attack = existing ?? { id: s.nextId++, attacker, target, troops: 0, startTroops: 0, captured: 0, fx, fy, acc: 0, amphibious: false, lx: -1, ly: -1, lr: 0 }
  if (existing) { a.fx = fx; a.fy = fy }
  seedAttack(s, w, a)
  if (!a.heap!.size) return { ok: false, reason: 'No border contact — build a port to land across water' }
  e.troops -= troops
  a.troops += troops; a.startTroops += troops
  if (!existing) {
    s.attacks.push(a)
    if (target >= 0) { s.empires[target].hitBy = attacker; s.empires[target].hitAt = s.time }
    pushEvent(s, 'attack', attacker, target)
  }
  return { ok: true }
}

export function retreat(s: GameState, id: number) {
  const k = s.attacks.findIndex((a) => a.id === id)
  if (k < 0) return
  const a = s.attacks[k]
  s.empires[a.attacker].troops += a.troops
  s.attacks.splice(k, 1)
}

function postMultiplier(s: GameState, target: number, x: number, y: number): number {
  const posts = s.postsBy[target]
  if (!posts?.length) return 1
  let bonus = 0
  const r2 = B.POST_RADIUS * B.POST_RADIUS
  for (const p of posts) if ((p.x - x) ** 2 + (p.y - y) ** 2 <= r2) bonus += B.POST_DEFENCE
  return 1 + Math.min(B.POST_DEFENCE_MAX, bonus)
}

function alertPosts(s: GameState, defender: number, x: number, y: number) {
  const posts = s.postsBy[defender]
  if (!posts?.length) return
  const r2 = (B.POST_RADIUS * 1.6) ** 2
  for (const p of posts) if ((p.x - x) ** 2 + (p.y - y) ** 2 <= r2) { p.threatT = s.time; p.threatX = x; p.threatY = y }
}

function nextPixel(s: GameState, w: World, a: Attack): number {
  const tv = targetVal(a)
  for (let tries = 0; tries < 4; tries++) {
    while (a.heap!.size) {
      const key = a.heap!.keys[0]
      const p = a.heap!.pop()
      if (a.queued!.get(p) !== key) continue // superseded by a better push
      a.queued!.delete(p)
      if (s.owner[p] === tv && w.land[p] && (a.beach!.has(p) || touches(s, w, p, a.attacker + 1))) return p
    }
    if (s.time < (a.reseedAt ?? 0)) return -1
    seedAttack(s, w, a)
  }
  return -1
}

/** Running centre/spread of recent captures (window ~150 px), so the marker sits on the fighting area. */
function track(a: Attack, x: number, y: number) {
  if (a.lx < 0) { a.lx = x; a.ly = y; a.lr = 4; return }
  const k = 1 / Math.min(150, a.captured + 1)
  a.lx += (x - a.lx) * k
  a.ly += (y - a.ly) * k
  a.lr += (Math.hypot(x - a.lx, y - a.ly) - a.lr) * k
}

/** Advances one attack: captures pixels at a rate set by troop count, paying troops per pixel. */
function stepAttack(s: GameState, w: World, a: Attack, dt: number): boolean {
  const e = s.empires[a.attacker]
  const def = a.target >= 0 ? s.empires[a.target] : null
  if (def && !def.alive) return false
  a.acc += captureRate(a.troops) * (1 + e.railBoost) * dt
  let n = Math.floor(a.acc)
  a.acc -= n
  while (n-- > 0 && a.troops > 0) {
    const p = nextPixel(s, w, a)
    if (p < 0) { a.acc = 0; return false }
    const x = p % w.w, y = (p / w.w) | 0
    let cost = B.NEUTRAL_COST
    if (def) {
      cost = (B.ENEMY_COST + (def.troops / Math.max(1, def.pixels)) * B.DENSITY_COST) * postMultiplier(s, a.target, x, y)
      def.troops = Math.max(0, def.troops - cost * B.KILL_RATIO)
      alertPosts(s, a.target, x, y)
    }
    if (a.beach!.has(p)) cost *= B.AMPHIBIOUS_COST
    a.troops -= cost
    setOwner(s, w, p, a.attacker + 1)
    a.captured++
    track(a, x, y)
    const depth = a.heap!.popDepth
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy
      if (!inBounds(w, nx, ny)) continue
      const q = ny * w.w + nx
      if (w.land[q] && s.owner[q] === targetVal(a)) pushPixel(s, w, a, q, depth + (dx && dy ? 1.41 : 1))
    }
  }
  return a.troops > 0
}

export function stepAttacks(s: GameState, w: World, dt: number) {
  for (const a of [...s.attacks]) {
    if (!s.attacks.includes(a)) continue
    if (!a.heap) seedAttack(s, w, a)
    if (!stepAttack(s, w, a, dt)) {
      s.attacks.splice(s.attacks.indexOf(a), 1)
      const e = s.empires[a.attacker]
      if (a.troops > 0) e.troops += a.troops
      pushEvent(s, 'attackEnd', a.attacker, a.target, a.troops > 0 ? 1 : 0)
    }
  }
}
