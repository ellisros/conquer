import type { World } from '../world/types'
import { startAttack } from './attacks'
import { AI, B, type AiProfile } from './balance'
import { canPlace, costFor, placeBuilding } from './buildings'
import { draw } from './rng'
import { N8, inBounds } from './territory'
import type { BuildingType, Empire, GameState } from './types'

interface Contact { count: number; fx: number; fy: number }

/** Which targets (-1 = unclaimed land) does this empire border, and where? */
function contacts(s: GameState, w: World, e: Empire): Map<number, Contact> {
  const out = new Map<number, Contact>()
  const stride = Math.max(1, Math.floor(e.edge.length / 4000))
  for (let i = Math.floor(draw(s) * stride); i < e.edge.length; i += stride) {
    const p = e.edge[i]
    const x = p % w.w, y = (p / w.w) | 0
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy
      if (!inBounds(w, nx, ny)) continue
      const q = ny * w.w + nx
      if (!w.land[q]) continue
      const t = s.owner[q] - 1
      if (t === e.id) continue
      const c = out.get(t) ?? { count: 0, fx: nx, fy: ny }
      c.count++
      if (draw(s) < 1 / c.count) { c.fx = nx; c.fy = ny }
      out.set(t, c)
    }
  }
  return out
}

function findSpot(s: GameState, w: World, e: Empire, type: BuildingType): [number, number] | null {
  if (!e.edge.length) return null
  const cx = e.sx / e.pixels, cy = e.sy / e.pixels
  for (let tries = 0; tries < 40; tries++) {
    const p = e.edge[Math.floor(draw(s) * e.edge.length)]
    let x = p % w.w, y = (p / w.w) | 0
    if (type === 'city' || type === 'factory') {
      const t = 0.1 + draw(s) * 0.4
      x = Math.round(x + (cx - x) * t); y = Math.round(y + (cy - y) * t)
    } else if (type === 'post') {
      // Only worth building where an enemy is within reach.
      let enemy = false
      for (const [dx, dy] of N8) {
        const nx = x + dx * 12, ny = y + dy * 12
        if (inBounds(w, nx, ny) && s.owner[ny * w.w + nx] && s.owner[ny * w.w + nx] !== e.id + 1) { enemy = true; break }
      }
      if (!enemy) continue
    }
    if (canPlace(s, w, e.id, type, x, y).ok) return [x, y]
  }
  return null
}

function spend(s: GameState, w: World, e: Empire, p: AiProfile, bordersEnemy: boolean, landContact: boolean) {
  const underAttack = s.attacks.some((a) => a.target === e.id)
  for (let n = 0; n < 2; n++) {
    const want: [BuildingType, number][] = [
      ['city', e.pop > e.maxPop * 0.8 ? 3 : 1.2],
      ['factory', e.counts.factory < e.counts.city ? 1.6 : 0.6],
      ['port', e.counts.port < 1 + e.pixels / 8000 ? (landContact ? 1.1 : 4) : 0.3],
      ['post', underAttack ? 3 : bordersEnemy ? 0.7 : 0],
    ]
    want.sort((a, b) => b[1] * (1 + draw(s) * p.blunder * 2) - a[1] * (1 + draw(s) * p.blunder * 2))
    let bought = false
    for (const [type, desire] of want) {
      if (desire <= 0 || e.gold < costFor(s, e.id, type)) continue
      const spot = findSpot(s, w, e, type)
      if (spot && placeBuilding(s, w, e.id, type, spot[0], spot[1]).ok) { bought = true; break }
    }
    if (!bought) break
  }
}

function attack(s: GameState, w: World, e: Empire, p: AiProfile, found: Map<number, Contact>) {
  if (s.time < B.AI_GRACE) return
  const mine = s.attacks.filter((a) => a.attacker === e.id)
  if (mine.length >= p.maxAttacks || draw(s) < p.idle) return
  const available = e.troops * (1 - p.reserve)
  if (available < 80) return

  const myDensity = e.troops / Math.max(1, e.pixels)
  let best = -2, bestScore = 0
  for (const [t, c] of found) {
    if (mine.some((a) => a.target === t)) continue
    let score: number
    if (t < 0) score = c.count ** 0.5 * (e.pixels < 4000 ? 1.5 : 1)
    else {
      const d = s.empires[t]
      if (!d.alive) continue
      const ratio = myDensity / Math.max(0.05, d.troops / Math.max(1, d.pixels))
      if (ratio < 0.6) continue
      score = c.count ** 0.5 * (1 + 0.5 * p.aggression) * Math.min(2, ratio)
      if (d.isPlayer) score *= p.hunt
      if (t === e.hitBy && s.time - e.hitAt < 90) score *= 1.4
      if (d.pixels < 600) score *= 1.4
    }
    score *= 1 + (draw(s) - 0.5) * 2 * p.blunder
    if (score > bestScore) { bestScore = score; best = t }
  }
  if (best === -2) {
    // Nothing on foot: try a landing from our ports.
    if (e.counts.port > 0) startAttack(s, w, e.id, -1, available * p.commit)
    return
  }
  const c = found.get(best)!
  startAttack(s, w, e.id, best, available * p.commit * (best < 0 ? 0.8 : 1), c.fx, c.fy)
}

export function aiThink(s: GameState, w: World, id: number) {
  const e = s.empires[id]
  const p = AI[s.config.difficulty]
  if (!e.pixels) return
  const found = contacts(s, w, e)
  const landContact = found.size > 0
  const bordersEnemy = [...found.keys()].some((t) => t >= 0)
  spend(s, w, e, p, bordersEnemy, landContact)
  attack(s, w, e, p, found)
}
