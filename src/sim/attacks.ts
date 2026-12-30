import type { World } from '../world/types'
import { AI, B, captureRate, levelPower } from './balance'
import { rangeOf } from './buildings'
import { pactWith } from './diplomacy'
import { pushEvent } from './events'
import { MinHeap } from './path'
import { draw } from './rng'
import { inner, inside, off8, setOwner, touches } from './territory'
import type { Attack, GameState } from './types'

export type ActionResult = { ok: true } | { ok: false; reason: string }

const targetVal = (a: Attack) => a.target + 1

/**
 * Frontier order = chamfer distance from the starting border (orthogonal 1, diagonal 1.41), a nudge
 * for pixels already wrapped by our land (fills notches), a little noise, and a pull toward the
 * clicked target that makes the wave lean that way while still widening. Fronts advance as clean, slightly organic waves instead of scattered pixels.
 */
function pushPixel(s: GameState, w: World, a: Attack, p: number, depth: number) {
  const own = a.attacker + 1
  const off = off8(w.w), safe = inner(w, p)
  let wrap = 0
  for (let k = 0; k < 4; k++) if ((safe || inside(w, p, k)) && s.owner[p + off[k]] === own) wrap++
  let key = depth - wrap * 0.35 + draw(s) * 0.3
  if (a.fx >= 0) key += B.FOCUS_PULL * Math.hypot((p % w.w) - a.fx, ((p / w.w) | 0) - a.fy)
  const prev = a.queued!.get(p)
  if (prev !== undefined && prev <= key + 0.05) return
  a.queued!.set(p, key)
  a.heap!.push(key, p, depth)
}

/** (Re)builds the set of capturable pixels touching the attacker's land. */
export function seedAttack(s: GameState, w: World, a: Attack) {
  a.heap = new MinHeap(); a.queued = new Map()
  const e = s.empires[a.attacker]
  const tv = targetVal(a)
  const off = off8(w.w)
  for (const p of e.edge) {
    const safe = inner(w, p)
    for (let k = 0; k < 8; k++) {
      if (!safe && !inside(w, p, k)) continue
      const q = p + off[k]
      if (w.land[q] && s.owner[q] === tv) pushPixel(s, w, a, q, 0)
    }
  }
  a.reseedAt = s.time + 4
}

export function startAttack(s: GameState, w: World, attacker: number, target: number, troops: number, fx = -1, fy = -1): ActionResult {
  const e = s.empires[attacker]
  if (s.over) return { ok: false, reason: 'Match is over' }
  if (!e?.alive) return { ok: false, reason: 'Empire destroyed' }
  if (target === attacker) return { ok: false, reason: 'That is your own land' }
  if (target >= 0 && !s.empires[target]?.alive) return { ok: false, reason: 'Empire already destroyed' }
  const pact = target >= 0 ? pactWith(s, attacker, target) : undefined
  if (pact) return { ok: false, reason: `Peace treaty with ${s.empires[target].name} (${Math.ceil(pact.until - s.time)} s left)` }
  troops = Math.min(troops, e.troops)
  if (troops < B.MIN_ATTACK) return { ok: false, reason: 'Not enough troops' }

  const existing = s.attacks.find((a) => a.attacker === attacker && a.target === target)
  const a: Attack = existing ?? { id: s.nextId++, attacker, target, troops: 0, startTroops: 0, captured: 0, fx, fy, acc: 0, lx: -1, ly: -1, lr: 0 }
  if (existing) { a.fx = fx; a.fy = fy }
  seedAttack(s, w, a)
  if (!a.heap!.size) return { ok: false, reason: 'No border there: click across water to send a boat' }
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

/** no post reaches further than this, squared: skips the exact range for far ones */
const FAR2 = 180 * 180

function postMultiplier(s: GameState, target: number, x: number, y: number): number {
  const posts = s.postsBy[target]
  if (!posts?.length) return 1
  let bonus = 0
  const str = s.empires[target].mods.post
  for (const p of posts) {
    const d2 = (p.x - x) ** 2 + (p.y - y) ** 2
    if (d2 > FAR2 || p.off > s.time) continue
    if (d2 <= rangeOf(s, target, p.type, p.level) ** 2) bonus += (p.type === 'fortress' ? B.FORTRESS_DEFENCE : B.POST_DEFENCE) * levelPower(p.level) * str
  }
  return 1 + Math.min(B.POST_DEFENCE_MAX * str, bonus)
}

function alertPosts(s: GameState, defender: number, x: number, y: number) {
  const posts = s.postsBy[defender]
  if (!posts?.length) return
  const r2 = (rangeOf(s, defender, 'post') * 1.6) ** 2
  for (const p of posts) if (p.type === 'post' && (p.x - x) ** 2 + (p.y - y) ** 2 <= r2) { p.threatT = s.time; p.threatX = x; p.threatY = y }
}

function nextPixel(s: GameState, w: World, a: Attack): number {
  const tv = targetVal(a)
  for (let tries = 0; tries < 4; tries++) {
    while (a.heap!.size) {
      const key = a.heap!.keys[0]
      const p = a.heap!.pop()
      if (a.queued!.get(p) !== key) continue // superseded by a better push
      a.queued!.delete(p)
      if (s.owner[p] === tv && w.land[p] && touches(s, w, p, a.attacker + 1)) return p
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
  a.acc += captureRate(a.troops, !!def, a.queued!.size) * (1 + e.railBoost) * (def ? e.mods.speed : e.mods.speed + e.mods.settle - 1) * dt
  const tv = targetVal(a)
  let n = Math.floor(a.acc)
  a.acc -= n
  while (n-- > 0 && a.troops > 0) {
    const p = nextPixel(s, w, a)
    if (p < 0) { a.acc = 0; return false }
    const x = p % w.w, y = (p / w.w) | 0
    let cost = B.NEUTRAL_COST
    if (def) {
      cost = (B.ENEMY_COST + (def.troops / Math.max(1, def.pixels)) * B.DENSITY_COST) * postMultiplier(s, a.target, x, y) * e.mods.cost * def.mods.guard
      if (def.isPlayer && !e.isPlayer) cost *= AI[s.config.difficulty].playerDefence
      // Soldiers are people: battle deaths come out of both populations.
      const killed = Math.min(def.troops, (cost / (e.mods.cost * def.mods.guard)) * B.KILL_RATIO * e.mods.kill)
      def.troops -= killed
      def.pop = Math.max(0, def.pop - killed)
      // Field hospitals send some of the fallen home alive.
      const saved = cost * Math.min(0.6, e.mods.heal)
      e.troops += saved
      e.pop = Math.max(0, e.pop - cost + saved)
      alertPosts(s, a.target, x, y)
    }
    // Into unclaimed land the "cost" are settlers: they leave the army but stay in the population.
    a.troops -= cost
    setOwner(s, w, p, a.attacker + 1)
    a.captured++
    track(a, x, y)
    const depth = a.heap!.popDepth
    const off = off8(w.w), safe = inner(w, p)
    for (let k = 0; k < 8; k++) {
      if (!safe && !inside(w, p, k)) continue
      const q = p + off[k]
      if (w.land[q] && s.owner[q] === tv) pushPixel(s, w, a, q, depth + (k < 4 ? 1 : 1.41))
    }
  }
  // A remnant under one soldier would crawl forever at ~0 px/s: send it home and end the front.
  return a.troops >= 1
}

export function stepAttacks(s: GameState, w: World, dt: number) {
  for (const a of [...s.attacks]) {
    if (!s.attacks.includes(a)) continue
    if (!a.heap) seedAttack(s, w, a)
    if (!stepAttack(s, w, a, dt)) {
      s.attacks.splice(s.attacks.indexOf(a), 1)
      const e = s.empires[a.attacker]
      if (a.troops > 0) e.troops += a.troops
      pushEvent(s, 'attackEnd', a.attacker, a.target, a.troops >= 1 ? 1 : 0)
    }
  }
}
