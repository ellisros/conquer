import type { World } from '../world/types'
import type { ActionResult } from './attacks'
import { B, WEAPON_INFO } from './balance'
import { removeBuilding } from './buildings'
import { pactWith } from './diplomacy'
import { pushEvent, pushFx } from './events'
import { draw } from './rng'
import { inBounds, setOwner } from './territory'
import { WEAPONS, type Building, type GameState, type Missile, type Weapon } from './types'

/** Silos and their warheads: launch, air-defence interception, detonation. */

/** The ready silo nearest to the target, or null if every silo is reloading. */
export function readySilo(s: GameState, id: number, tx: number, ty: number): Building | null {
  let best: Building | null = null, bd = Infinity
  for (const b of s.buildings) {
    if (b.owner !== id || b.type !== 'silo' || b.nextShot > s.time) continue
    const d = (b.x - tx) ** 2 + (b.y - ty) ** 2
    if (d < bd) { bd = d; best = b }
  }
  return best
}

/** Seconds until this empire's next silo is ready (0 = ready now, Infinity = no silos). */
export function siloWait(s: GameState, id: number): number {
  let t = Infinity
  for (const b of s.buildings) if (b.owner === id && b.type === 'silo') t = Math.min(t, Math.max(0, b.nextShot - s.time))
  return t
}

export function launchMissile(s: GameState, w: World, id: number, weapon: Weapon, tx: number, ty: number): ActionResult {
  const e = s.empires[id]
  const info = WEAPON_INFO[weapon]
  if (s.over || !e.alive) return { ok: false, reason: 'Match is over' }
  if (!inBounds(w, tx, ty)) return { ok: false, reason: 'Aim at the map' }
  if (!e.counts.silo) return { ok: false, reason: 'Build a missile silo first' }
  const silo = readySilo(s, id, tx, ty)
  if (!silo) return { ok: false, reason: `Silos reloading (${Math.ceil(siloWait(s, id))} s)` }
  if (e.gold < info.cost) return { ok: false, reason: `${info.name} costs ${info.cost} gold` }
  const victim = s.owner[ty * w.w + tx] - 1
  if (victim === id) return { ok: false, reason: 'That would hit your own land' }
  const pact = victim >= 0 ? pactWith(s, id, victim) : undefined
  if (pact) return { ok: false, reason: `Peace treaty with ${s.empires[victim].name} (${Math.ceil(pact.until - s.time)} s left)` }
  e.gold -= info.cost
  e.launched++
  silo.nextShot = s.time + B.SILO_RELOAD
  const dist = Math.hypot(tx - silo.x, ty - silo.y)
  s.missiles.push({ id: s.nextId++, owner: id, weapon, x0: silo.x, y0: silo.y, x1: tx, y1: ty, t0: s.time, dur: Math.max(B.MISSILE_MIN_FLIGHT, dist / B.MISSILE_SPEED), checked: false })
  if (victim >= 0) { s.empires[victim].hitBy = id; s.empires[victim].hitAt = s.time }
  pushEvent(s, 'launch', id, victim, WEAPONS.indexOf(weapon), tx, ty)
  return { ok: true }
}

/** Air defence gets one volley at each missile on its way down: every covering site may fire. */
function intercept(s: GameState, m: Missile): boolean {
  const r2 = B.SAM_RADIUS * B.SAM_RADIUS
  const hit = WEAPON_INFO[m.weapon].hit
  for (const b of s.buildings) {
    if (b.type !== 'sam' || b.owner === m.owner || b.nextShot > s.time) continue
    if ((b.x - m.x1) ** 2 + (b.y - m.y1) ** 2 > r2) continue
    b.nextShot = s.time + B.SAM_RELOAD
    if (draw(s) >= hit) continue
    s.empires[b.owner].intercepts++
    const t = 0.75
    pushFx(s, { k: 'intercept', x: m.x0 + (m.x1 - m.x0) * t, y: m.y0 + (m.y1 - m.y0) * t })
    pushEvent(s, 'intercept', b.owner, m.owner, WEAPONS.indexOf(m.weapon), m.x1, m.y1)
    return true
  }
  return false
}

/**
 * Detonation. Every weapon destroys buildings, kills people in proportion to the land hit and
 * mauls armies fighting nearby; bombs also burn ground zero back to unclaimed land.
 */
function detonate(s: GameState, w: World, m: Missile) {
  const r = WEAPON_INFO[m.weapon].radius
  const bomb = m.weapon !== 'strike'
  const hitPx = new Map<number, number>()
  let cleared = 0
  const { x1: cx, y1: cy } = m
  const victim = s.owner[cy * w.w + cx] - 1
  for (let y = Math.max(0, cy - r); y <= Math.min(w.h - 1, cy + r); y++) for (let x = Math.max(0, cx - r); x <= Math.min(w.w - 1, cx + r); x++) {
    const d = Math.hypot(x - cx, y - cy)
    if (d > r) continue
    const p = y * w.w + x
    const o = s.owner[p]
    if (!o || !w.land[p]) continue
    hitPx.set(o - 1, (hitPx.get(o - 1) ?? 0) + 1)
    // Ground zero always burns; the rim burns patchily.
    if (bomb && (d <= r * 0.7 || draw(s) < 1 - (d - r * 0.7) / (r * 0.3))) { setOwner(s, w, p, 0); cleared++ }
  }
  const kill = m.weapon === 'strike' ? 3 : 2
  for (const [id, n] of hitPx) {
    const v = s.empires[id]
    const share = n / Math.max(1, v.pixels + (bomb ? n : 0))
    v.troops -= v.troops * Math.min(0.9, share * kill)
    if (bomb) v.pop -= v.pop * Math.min(0.9, share * 1.5)
    if (id !== m.owner) { v.hitBy = m.owner; v.hitAt = s.time }
  }
  // Armies fighting in the blast.
  const maul = m.weapon === 'strike' ? 0.4 : m.weapon === 'atom' ? 0.7 : 1
  for (const a of s.attacks) {
    if (a.lx < 0 || (a.lx - cx) ** 2 + (a.ly - cy) ** 2 > (r + a.lr) ** 2) continue
    a.troops *= 1 - maul
  }
  if (bomb) s.craters.push({ x: cx, y: cy, r, until: s.time + B.FALLOUT })
  s.boats = s.boats.filter((b) => !bomb || (b.x - cx) ** 2 + (b.y - cy) ** 2 > r * r)
  for (const b of [...s.buildings]) if ((b.x - cx) ** 2 + (b.y - cy) ** 2 <= r * r) removeBuilding(s, b.id)
  pushFx(s, { k: 'blast', x: cx, y: cy, r, c: m.owner, w: WEAPONS.indexOf(m.weapon) })
  pushEvent(s, 'blast', m.owner, victim, cleared, cx, cy)
}

export const inCrater = (s: GameState, x: number, y: number) => s.craters.some((c) => (c.x - x) ** 2 + (c.y - y) ** 2 <= c.r * c.r)

export function stepMissiles(s: GameState, w: World) {
  if (s.craters.length && s.craters[0].until < s.time) s.craters = s.craters.filter((c) => c.until >= s.time)
  for (const m of [...s.missiles]) {
    const t = (s.time - m.t0) / m.dur
    if (!m.checked && t >= 0.6) {
      m.checked = true
      if (intercept(s, m)) { s.missiles = s.missiles.filter((x) => x !== m); continue }
    }
    if (t < 1) continue
    s.missiles = s.missiles.filter((x) => x !== m)
    detonate(s, w, m)
  }
}
