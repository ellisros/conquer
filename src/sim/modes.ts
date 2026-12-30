import type { World } from '../world/types'
import { HILL_TIME, KINGSLAYER_KILLS, MODES, type Mode } from './content'
import { draw } from './rng'
import type { GameState } from './types'

export const modeOf = (s: GameState): Mode => MODES.find((m) => m.id === s.config.mode) ?? MODES[0]
export const winShare = (s: GameState) => modeOf(s).share ?? 1

/** King of the hill: a zone on one of the big landmasses, away from the map's rim. */
export function placeHill(s: GameState, w: World) {
  if (s.config.mode !== 'hill') return null
  const m = w.masses.reduce((a, b) => (b.size > a.size ? b : a))
  const r = Math.round(Math.max(18, Math.min(45, Math.sqrt(m.size) / 14)))
  let best = m.samples[0], bs = -1
  for (let i = 0; i < 60; i++) {
    const p = m.samples[Math.floor(draw(s) * m.samples.length)]
    const x = p % w.w, y = (p / w.w) | 0
    let land = 0
    for (let k = 0; k < 40; k++) { const a = k * 2.4, d = r * Math.sqrt(k / 40); const q = Math.round(y + Math.sin(a) * d) * w.w + Math.round(x + Math.cos(a) * d); if (w.mass[q] === m.id) land++ }
    const score = land - Math.hypot(x / w.w - 0.5, y / w.h - 0.5) * 12
    if (score > bs) { bs = score; best = p }
  }
  return { x: best % w.w, y: (best / w.w) | 0, r, by: -1, held: {} }
}

/** Once a second: who holds most of the zone? */
function stepHill(s: GameState, w: World) {
  const h = s.hill
  if (!h) return
  const n = new Map<number, number>()
  let land = 0
  for (let y = Math.max(0, h.y - h.r); y <= Math.min(w.h - 1, h.y + h.r); y++) for (let x = Math.max(0, h.x - h.r); x <= Math.min(w.w - 1, h.x + h.r); x++) {
    const p = y * w.w + x
    if ((x - h.x) ** 2 + (y - h.y) ** 2 > h.r * h.r || !w.land[p]) continue
    land++
    if (s.owner[p]) n.set(s.owner[p] - 1, (n.get(s.owner[p] - 1) ?? 0) + 1)
  }
  h.by = -1
  for (const [id, k] of n) if (k > land / 2) h.by = id
  if (h.by >= 0) h.held[h.by] = (h.held[h.by] ?? 0) + 1
}

/** Called once a second. Returns the winner's id, or -1 while the match goes on. */
export function checkMode(s: GameState, w: World): number {
  stepHill(s, w)
  const alive = s.empires.filter((e) => e.alive)
  if (alive.length === 1) return alive[0].id
  const lead = s.empires.reduce((a, e) => (e.pixels > a.pixels ? e : a), s.empires[0])
  const m = modeOf(s)
  if (m.share && lead.pixels / w.landCount >= m.share) return lead.id
  if (s.hill && s.hill.by >= 0 && s.hill.held[s.hill.by] >= HILL_TIME) return s.hill.by
  if (m.id === 'kingslayer') { const k = alive.find((e) => e.kills >= KINGSLAYER_KILLS); if (k) return k.id }
  if (m.limit && s.time >= m.limit) {
    const me = s.empires.find((e) => e.isPlayer && e.alive)
    return m.id === 'survival' && me ? me.id : lead.id
  }
  return -1
}

