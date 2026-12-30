import type { World } from '../world/types'
import { B } from './balance'
import { removeBuilding } from './buildings'
import { HAPPENINGS } from './content'
import { pushEvent, pushFx } from './events'
import { addBuff, hasRule, learn, pickTech } from './nation'
import { draw } from './rng'
import { inBounds, isCoastal, setOwner } from './territory'
import type { Empire, GameState } from './types'

/** World events: now and then something happens to one country, a kind of country, or everyone. */

const FIRST = 75, GAP = 45, SPREAD = 40

export const firstHappening = () => FIRST

export function stepHappenings(s: GameState, w: World) {
  if (s.time < s.nextHappening || hasRule(s, 'noEvents')) return
  s.nextHappening = s.time + (GAP + draw(s) * SPREAD) * (hasRule(s, 'manyEvents') ? 1 / 3 : 1)
  happen(s, w, Math.floor(draw(s) * HAPPENINGS.length))
}

function pickTargets(s: GameState, w: World, who: (typeof HAPPENINGS)[number]['who']): Empire[] {
  const alive = s.empires.filter((e) => e.alive && e.pixels)
  const sorted = [...alive].sort((a, b) => b.pixels - a.pixels)
  const fighting = new Set(s.attacks.filter((a) => a.target >= 0).flatMap((a) => [a.attacker, a.target]))
  switch (who) {
    case 'all': return alive
    case 'leader': return sorted.slice(0, 1)
    case 'weak': return sorted.slice(-Math.max(1, Math.ceil(sorted.length / 5)))
    case 'coastal': return alive.filter((e) => e.counts.port > 0 || e.edge.some((p, i) => i % 40 === 0 && isCoastal(w, p % w.w, (p / w.w) | 0)))
    case 'warring': return alive.filter((e) => fighting.has(e.id))
    case 'peaceful': return alive.filter((e) => !fighting.has(e.id))
    case 'one': {
      // The player is in the story more often than one country in a hundred would be.
      const me = alive.find((e) => e.isPlayer)
      return me && draw(s) < 0.3 ? [me] : [alive[Math.floor(draw(s) * alive.length)]]
    }
  }
}

export function happen(s: GameState, w: World, index: number, forced?: Empire) {
  const h = HAPPENINGS[index]
  const targets = forced ? [forced] : pickTargets(s, w, h.who)
  if (!targets.length || !targets[0]) return
  let x = -1, y = -1
  for (const e of targets) {
    if (h.fx) addBuff(s, e, h.id, h.name, h.good, h.secs ?? 45, h.fx)
    // Bigger countries feel the same event in bigger numbers.
    if (h.gold) e.gold += Math.round(h.gold * (1 + e.pixels / 12000))
    if (h.pop) { const d = e.pop * h.pop; e.pop += d; if (d < 0) e.troops *= 1 + h.pop }
    if (h.troops) { const d = e.troops * h.troops; e.troops += d; e.pop = Math.max(e.troops, e.pop + d) }
    if (h.special === 'windfall') e.gold += Math.round(300 + s.time * 1.5)
    if (h.special === 'eureka' && !hasRule(s, 'noTech')) { const t = pickTech(s, e, 'Economy'); if (t) learn(s, e, t.id) }
  }
  const e = targets[0]
  if (h.special === 'meteor' || h.special === 'rebels') {
    const p = e.edge[Math.floor(draw(s) * e.edge.length)]
    x = p % w.w; y = (p / w.w) | 0
    const meteor = h.special === 'meteor'
    const r = meteor ? 14 : Math.max(10, Math.min(45, Math.round(Math.sqrt(e.pixels) * 0.18)))
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r * (0.8 + draw(s) * 0.4) || !inBounds(w, x + dx, y + dy)) continue
      const q = (y + dy) * w.w + x + dx
      if (w.land[q] && s.owner[q] && (meteor || s.owner[q] === e.id + 1)) setOwner(s, w, q, 0)
    }
    for (const b of s.buildings.filter((b) => (b.x - x) ** 2 + (b.y - y) ** 2 <= r * r && (meteor || b.owner === e.id))) removeBuilding(s, b.id)
    s.craters.push({ x, y, r, until: s.time + B.FALLOUT * (meteor ? 1 : 0.4) })
    s.craters.sort((a, b) => a.until - b.until)
    if (meteor) pushFx(s, { k: 'blast', x, y, r, c: e.id, w: 1 })
  } else if (h.special === 'quake') {
    const own = s.buildings.filter((b) => b.owner === e.id)
    const at = own[Math.floor(draw(s) * own.length)]
    if (at) {
      x = at.x; y = at.y
      for (const b of own.filter((b) => (b.x - x) ** 2 + (b.y - y) ** 2 < 60 * 60).slice(0, 3)) { pushFx(s, { k: 'blast', x: b.x, y: b.y, r: 4, c: e.id, w: 0 }); removeBuilding(s, b.id) }
    }
  }
  pushEvent(s, 'happening', targets.length === 1 ? e.id : -1, targets.some((t) => t.isPlayer) ? 0 : -1, index, x, y)
}
