import type { World } from '../world/types'
import type { ActionResult } from './attacks'
import { startAttack } from './attacks'
import { B, MILITARY, NUKES, WEAPON_INFO, levelPower } from './balance'
import { addPower, rangeOf, removeBuilding } from './buildings'
import { pactWith } from './diplomacy'
import { pushEvent, pushFx } from './events'
import { hasRule } from './nation'
import { draw } from './rng'
import { inBounds, setOwner } from './territory'
import { WEAPONS, type Building, type GameState, type Missile, type Weapon } from './types'

/** Silos and their warheads: launch, air-defence interception, detonation. */

/** The ready silo nearest to the target, or null if every silo is reloading. */
export function readySilo(s: GameState, id: number, tx: number, ty: number): Building | null {
  let best: Building | null = null, bd = Infinity
  for (const b of s.byType.silo) {
    if (b.owner !== id || b.nextShot > s.time || b.off > s.time) continue
    const d = (b.x - tx) ** 2 + (b.y - ty) ** 2
    if (d < bd) { bd = d; best = b }
  }
  return best
}

/** Seconds until this empire's next silo is ready (0 = ready now, Infinity = no silos). */
export function siloWait(s: GameState, id: number): number {
  let t = Infinity
  for (const b of s.byType.silo) if (b.owner === id) t = Math.min(t, Math.max(0, b.nextShot - s.time, b.off - s.time))
  return t
}

export const weaponCost = (s: GameState, id: number, weapon: Weapon) => Math.round(WEAPON_INFO[weapon].cost * s.empires[id].mods.rocket)
export const blastRadius = (s: GameState, id: number, weapon: Weapon) => Math.round(WEAPON_INFO[weapon].radius * (weapon === 'airdrop' ? 1 : s.empires[id].mods.blast))

/** `troops` only matters for paratroopers. */
export function launchMissile(s: GameState, w: World, id: number, weapon: Weapon, tx: number, ty: number, troops = 0): ActionResult {
  const e = s.empires[id]
  const info = WEAPON_INFO[weapon]
  if (s.over || !e.alive) return { ok: false, reason: 'Match is over' }
  if (!inBounds(w, tx, ty)) return { ok: false, reason: 'Aim at the map' }
  if (hasRule(s, 'noMissiles')) return { ok: false, reason: 'Missiles are banned in this match' }
  if (NUKES.has(weapon) && hasRule(s, 'noNukes')) return { ok: false, reason: 'The test ban forbids that weapon' }
  if (!e.counts.silo) return { ok: false, reason: 'Build a missile silo first' }
  const silo = readySilo(s, id, tx, ty)
  if (!silo) return { ok: false, reason: `Silos reloading (${Math.ceil(siloWait(s, id))} s)` }
  const cost = weaponCost(s, id, weapon)
  if (e.gold < cost) return { ok: false, reason: `${info.name} costs ${cost} gold` }
  const victim = s.owner[ty * w.w + tx] - 1
  if (victim === id) return { ok: false, reason: 'That would hit your own land' }
  const pact = victim >= 0 ? pactWith(s, id, victim) : undefined
  if (pact) return { ok: false, reason: `Peace treaty with ${s.empires[victim].name} (${Math.ceil(pact.until - s.time)} s left)` }
  if (weapon === 'airdrop') {
    if (!w.land[ty * w.w + tx]) return { ok: false, reason: 'Paratroopers need land to drop on' }
    troops = Math.min(troops, e.troops)
    if (troops < B.BOAT_MIN) return { ok: false, reason: `A drop needs at least ${B.BOAT_MIN} troops` }
    e.troops -= troops
  }
  e.gold -= cost
  e.launched++
  silo.nextShot = s.time + (B.SILO_RELOAD * e.mods.reload) / levelPower(silo.level)
  const fly = (kind: Weapon, x: number, y: number, delay: number) => {
    const dur = info.flight ?? Math.max(B.MISSILE_MIN_FLIGHT, Math.hypot(x - silo.x, y - silo.y) / B.MISSILE_SPEED)
    s.missiles.push({ id: s.nextId++, owner: id, weapon: kind, x0: silo.x, y0: silo.y, x1: x, y1: y, t0: s.time + delay, dur, checked: false, ...(weapon === 'airdrop' ? { troops } : {}) })
  }
  if (info.split) for (let i = 0; i < info.split.count; i++) {
    // The first warhead goes where you aimed; the rest scatter evenly around it.
    const a = i * 2.4 + draw(s), d = i ? info.split.spread * Math.sqrt((i + 0.3) / info.split.count) : 0
    fly(info.split.into, Math.max(0, Math.min(w.w - 1, Math.round(tx + Math.cos(a) * d))), Math.max(0, Math.min(w.h - 1, Math.round(ty + Math.sin(a) * d))), i * 0.15)
  } else fly(weapon, tx, ty, 0)
  if (victim >= 0) { s.empires[victim].opinion -= s.empires[id].isPlayer ? 15 : 0; s.empires[victim].hitBy = id; s.empires[victim].hitAt = s.time }
  pushEvent(s, 'launch', id, victim, WEAPONS.indexOf(weapon), tx, ty)
  return { ok: true }
}

/** Air defence gets one volley at each missile on its way down: every covering site may fire. */
function intercept(s: GameState, m: Missile): boolean {
  const hit = WEAPON_INFO[m.weapon].hit / s.empires[m.owner].mods.dodge
  if (!hit) return false
  for (const b of s.byType.sam) {
    if (b.owner === m.owner || b.nextShot > s.time || b.off > s.time) continue
    if ((b.x - m.x1) ** 2 + (b.y - m.y1) ** 2 > rangeOf(s, b.owner, 'sam', b.level) ** 2) continue
    b.nextShot = s.time + B.SAM_RELOAD / levelPower(b.level)
    if (draw(s) >= Math.min(0.95, hit * s.empires[b.owner].mods.sam)) continue
    s.empires[b.owner].intercepts++
    const t = 0.75
    pushFx(s, { k: 'intercept', x: m.x0 + (m.x1 - m.x0) * t, y: m.y0 + (m.y1 - m.y0) * t })
    pushEvent(s, 'intercept', b.owner, m.owner, WEAPONS.indexOf(m.weapon), m.x1, m.y1)
    return true
  }
  return false
}

/**
 * Detonation, driven by the weapon's numbers: people and armies die in proportion to the land hit,
 * armies fighting inside are mauled, land burns back to unclaimed, buildings fall or go dark.
 */
function detonate(s: GameState, w: World, m: Missile) {
  if (m.weapon === 'airdrop') { landParatroopers(s, w, m); return }
  const info = WEAPON_INFO[m.weapon]
  const r = blastRadius(s, m.owner, m.weapon)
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
    if (info.burn && (info.burn < 1 ? draw(s) < info.burn : d <= r * 0.7 || draw(s) < 1 - (d - r * 0.7) / (r * 0.3))) { setOwner(s, w, p, 0); cleared++ }
  }
  for (const [id, n] of hitPx) {
    const v = s.empires[id]
    const share = n / Math.max(1, v.pixels + (info.burn ? n : 0))
    v.troops -= v.troops * Math.min(0.9, share * info.kill)
    v.pop -= v.pop * Math.min(0.9, share * info.popKill)
    if (id !== m.owner) { v.hitBy = m.owner; v.hitAt = s.time }
  }
  // Armies fighting in the blast.
  for (const a of s.attacks) {
    if (a.lx < 0 || (a.lx - cx) ** 2 + (a.ly - cy) ** 2 > (r + a.lr) ** 2) continue
    a.troops *= 1 - info.maul
  }
  if (info.fallout) s.craters.push({ x: cx, y: cy, r, until: s.time + B.FALLOUT * info.fallout })
  s.boats = s.boats.filter((b) => !info.burn || (b.x - cx) ** 2 + (b.y - cy) ** 2 > r * r)
  const inside = s.buildings.filter((b) => (b.x - cx) ** 2 + (b.y - cy) ** 2 <= r * r)
  if (info.buildings !== 'none') for (const b of inside) if (info.buildings === 'all' || MILITARY.has(b.type)) removeBuilding(s, b.id)
  if (info.emp) { for (const b of inside) if (b.owner !== m.owner) b.off = Math.max(b.off, s.time + info.emp); addPower(s) }
  pushFx(s, { k: 'blast', x: cx, y: cy, r, c: m.owner, w: info.size, tint: info.tint })
  pushEvent(s, 'blast', m.owner, victim, cleared, cx, cy)
}

/** The troops take the drop zone, then fight outward like any front. */
function landParatroopers(s: GameState, w: World, m: Missile) {
  const e = s.empires[m.owner], troops = m.troops ?? 0
  if (!e.alive) return
  const holder = s.owner[m.y1 * w.w + m.x1] - 1
  e.troops += troops
  pushEvent(s, 'landed', m.owner, holder, Math.round(troops), m.x1, m.y1)
  if (holder === m.owner || (holder >= 0 && pactWith(s, m.owner, holder))) return // friendly ground: they walk home
  const r = WEAPON_INFO.airdrop.radius
  for (let y = Math.max(0, m.y1 - r); y <= Math.min(w.h - 1, m.y1 + r); y++) for (let x = Math.max(0, m.x1 - r); x <= Math.min(w.w - 1, m.x1 + r); x++) {
    const p = y * w.w + x
    if ((x - m.x1) ** 2 + (y - m.y1) ** 2 <= r * r && w.land[p] && s.owner[p] === holder + 1) setOwner(s, w, p, m.owner + 1)
  }
  if (!startAttack(s, w, m.owner, holder, troops, m.x1, m.y1).ok) return
  const a = s.attacks.find((a) => a.attacker === m.owner && a.target === holder)
  if (a && a.lx < 0) { a.lx = m.x1; a.ly = m.y1 }
}

export const inCrater = (s: GameState, x: number, y: number) => s.craters.some((c) => (c.x - x) ** 2 + (c.y - y) ** 2 <= c.r * c.r)

export function stepMissiles(s: GameState, w: World) {
  if (s.craters.length) s.craters = s.craters.filter((c) => c.until >= s.time)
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
