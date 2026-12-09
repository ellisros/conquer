import type { MapData } from '../maps/types'
import { buildCity, buildFort, invade, routeTo, troopsNeeded } from './actions'
import { AI, B, cityCost, fortCost, type AiProfile } from './balance'
import { draw } from './rng'
import type { Empire, GameState } from './types'

/** Is any neighbour held by a different living empire? Only those borders can hurt us. */
function exposed(state: GameState, map: MapData, id: number, tid: number): boolean {
  return map.territories[tid].neighbours.some((l) => {
    const o = state.territories[l.id].owner
    return o >= 0 && o !== id && state.empires[o].alive
  })
}

function spend(state: GameState, map: MapData, e: Empire, owned: number[]) {
  // Reinforce anything under attack first.
  for (const inv of state.invasions) {
    const t = state.territories[inv.target]
    if (t.owner === e.id && t.fort < B.MAX_FORT && e.money >= fortCost(t.fort)) buildFort(state, e.id, inv.target)
  }
  for (let n = 0; n < 3; n++) {
    let best = -1, bestScore = -1
    for (const id of owned) {
      const t = state.territories[id]
      if (t.cities >= B.MAX_CITIES) continue
      const score = t.basePop / cityCost(t.cities)
      if (score > bestScore) { bestScore = score; best = id }
    }
    if (best >= 0 && e.money >= cityCost(state.territories[best].cities)) {
      // Occasionally spend on walls at a contested border instead.
      const border = owned.filter((id) => state.territories[id].fort < B.MAX_FORT && exposed(state, map, e.id, id))
      if (border.length && draw(state) < 0.2) {
        const f = border.sort((a, b) => state.territories[a].fort - state.territories[b].fort)[0]
        if (e.money >= fortCost(state.territories[f].fort)) { buildFort(state, e.id, f); continue }
      }
      buildCity(state, e.id, best)
    } else break
  }
}

function attack(state: GameState, map: MapData, e: Empire, owned: number[], p: AiProfile) {
  if (state.time < B.AI_GRACE) return
  const mine = state.invasions.filter((i) => i.attacker === e.id)
  if (mine.length >= p.maxInvasions || draw(state) < p.idle) return
  const available = e.army * (1 - p.reserve)
  if (available < 120) return

  const held = new Array(state.empires.length).fill(0)
  for (const t of state.territories) if (t.owner >= 0) held[t.owner]++

  const targets = new Set<number>()
  for (const id of owned) for (const l of map.territories[id].neighbours) {
    const o = state.territories[l.id].owner
    if (o !== e.id && (o < 0 || state.empires[o].alive)) targets.add(l.id)
  }

  let best = -1, bestScore = 0, bestNeed = 0
  for (const tid of targets) {
    if (mine.some((i) => i.target === tid)) continue
    const route = routeTo(state, map, e.id, tid)
    if (!route) continue
    const need = troopsNeeded(state, tid, route.sea, p.margin) + 15
    if (need > available) continue
    const t = state.territories[tid]
    let value = map.territories[tid].cells ** 0.6 * (1 + 0.15 * t.cities) * (t.owner < 0 ? 1 : 1 + 0.4 * p.aggression)
    if (t.owner >= 0) {
      if (state.empires[t.owner].isPlayer) value *= p.hunt
      if (t.owner === e.hitBy && state.time - e.hitAt < 90) value *= 1.4
      if (held[t.owner] === 1) value *= 1.3
    }
    const score = (value / need ** 0.7) * (1 + (draw(state) - 0.5) * 2 * p.blunder)
    if (score > bestScore) { bestScore = score; best = tid; bestNeed = need }
  }
  if (best >= 0) invade(state, map, e.id, best, Math.min(available, bestNeed * p.overkill * (0.95 + 0.1 * draw(state))))
}

export function aiThink(state: GameState, map: MapData, id: number) {
  const e = state.empires[id]
  const p = AI[state.config.difficulty]
  const owned: number[] = []
  state.territories.forEach((t, i) => { if (t.owner === id) owned.push(i) })
  if (!owned.length) return
  spend(state, map, e, owned)
  attack(state, map, e, owned, p)
}
