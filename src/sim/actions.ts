import type { MapData } from '../maps/types'
import { B, cityCost, defenceMul, fortCost } from './balance'
import type { GameEventKind, GameState } from './types'

export function pushEvent(state: GameState, kind: GameEventKind, a: number, b: number, territory: number) {
  state.events.push({ seq: state.nextSeq++, t: state.time, kind, a, b, territory })
  if (state.events.length > 80) state.events.splice(0, state.events.length - 80)
}

/** Best own territory to attack `target` from: land borders beat sea crossings, then nearest. */
export function routeTo(state: GameState, map: MapData, empire: number, target: number): { from: number; sea: boolean } | null {
  const tt = map.territories[target]
  let best: { from: number; sea: boolean } | null = null
  let bestD = Infinity
  for (const link of tt.neighbours) {
    if (state.territories[link.id].owner !== empire) continue
    const o = map.territories[link.id]
    const d = (o.cx - tt.cx) ** 2 + (o.cy - tt.cy) ** 2 + (link.sea ? 1e9 : 0)
    if (d < bestD) { bestD = d; best = { from: link.id, sea: link.sea } }
  }
  return best
}

export type ActionResult = { ok: true } | { ok: false; reason: string }

export function invade(state: GameState, map: MapData, attacker: number, target: number, troops: number): ActionResult {
  const e = state.empires[attacker]
  const t = state.territories[target]
  if (state.over) return { ok: false, reason: 'Match is over' }
  if (!e?.alive) return { ok: false, reason: 'Empire destroyed' }
  if (t.owner === attacker) return { ok: false, reason: 'Already yours' }
  const route = routeTo(state, map, attacker, target)
  if (!route) return { ok: false, reason: 'No border or sea route' }
  troops = Math.min(troops, e.army)
  if (troops < B.MIN_INVASION) return { ok: false, reason: 'Not enough troops' }
  e.army -= troops
  const existing = state.invasions.find((i) => i.attacker === attacker && i.target === target)
  if (existing) {
    existing.troops += troops
    return { ok: true }
  }
  state.invasions.push({ id: state.nextId++, attacker, target, troops, defStart: Math.max(1, t.garrison), from: route.from, sea: route.sea })
  if (t.owner >= 0) {
    state.empires[t.owner].hitBy = attacker
    state.empires[t.owner].hitAt = state.time
  }
  pushEvent(state, 'invade', attacker, t.owner, target)
  return { ok: true }
}

export function retreat(state: GameState, invasionId: number) {
  const k = state.invasions.findIndex((i) => i.id === invasionId)
  if (k < 0) return
  const inv = state.invasions[k]
  state.empires[inv.attacker].army += inv.troops
  state.invasions.splice(k, 1)
}

export function buildCity(state: GameState, empire: number, tid: number): ActionResult {
  const t = state.territories[tid]
  const e = state.empires[empire]
  if (t.owner !== empire) return { ok: false, reason: 'Not your territory' }
  if (t.cities >= B.MAX_CITIES) return { ok: false, reason: 'City limit reached' }
  const cost = cityCost(t.cities)
  if (e.money < cost) return { ok: false, reason: 'Not enough money' }
  e.money -= cost
  t.cities++
  return { ok: true }
}

export function buildFort(state: GameState, empire: number, tid: number): ActionResult {
  const t = state.territories[tid]
  const e = state.empires[empire]
  if (t.owner !== empire) return { ok: false, reason: 'Not your territory' }
  if (t.fort >= B.MAX_FORT) return { ok: false, reason: 'Fully fortified' }
  const cost = fortCost(t.fort)
  if (e.money < cost) return { ok: false, reason: 'Not enough money' }
  e.money -= cost
  t.fort++
  return { ok: true }
}

/** Troops needed to beat a garrison with the given margin (squared-law exchange: attacker wins if A*sea > defence). */
export function troopsNeeded(state: GameState, target: number, sea: boolean, margin = 1): number {
  const t = state.territories[target]
  return (t.garrison * defenceMul(t.fort) * margin) / (sea ? B.SEA_PENALTY : 1)
}
