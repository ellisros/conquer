import type { MapData } from '../maps/types'
import { aiThink } from './ai'
import { pushEvent } from './actions'
import { AI, B, defenceMul, maxPopOf } from './balance'
import { draw } from './rng'
import type { GameState, Invasion } from './types'

function capture(state: GameState, inv: Invasion) {
  const t = state.territories[inv.target]
  const prev = t.owner
  const atk = state.empires[inv.attacker]
  t.owner = inv.attacker
  if (prev >= 0) t.pop *= B.CAPTURE_POP_KEEP
  t.fort = 0
  t.garrison = inv.troops * 0.8
  atk.army += inv.troops * 0.2
  state.invasions.splice(state.invasions.indexOf(inv), 1)
  // Other columns of the same empire already marching here are absorbed.
  for (const o of [...state.invasions]) {
    if (o.target === inv.target && o.attacker === inv.attacker) {
      atk.army += o.troops
      state.invasions.splice(state.invasions.indexOf(o), 1)
    }
  }
  pushEvent(state, 'conquer', inv.attacker, prev, inv.target)
}

function fight(state: GameState, dt: number) {
  for (const inv of [...state.invasions]) {
    if (!state.invasions.includes(inv)) continue
    const t = state.territories[inv.target]
    if (t.owner === inv.attacker) {
      state.empires[inv.attacker].army += inv.troops
      state.invasions.splice(state.invasions.indexOf(inv), 1)
      continue
    }
    const atk = inv.troops * (inv.sea ? B.SEA_PENALTY : 1)
    const mul = defenceMul(t.fort)
    const def = t.garrison * mul
    inv.troops -= B.COMBAT_RATE * def * dt
    t.garrison -= (B.COMBAT_RATE * atk * dt) / mul
    if (t.garrison <= 0 && inv.troops > 0) {
      t.garrison = 0
      capture(state, inv)
    } else if (inv.troops <= 0) {
      t.garrison = Math.max(t.garrison, 1)
      state.invasions.splice(state.invasions.indexOf(inv), 1)
      pushEvent(state, 'repelled', inv.attacker, t.owner, inv.target)
    }
  }
}

function checkEnd(state: GameState, map: MapData) {
  const cells = new Array(state.empires.length).fill(0)
  const owned = new Array(state.empires.length).fill(0)
  state.territories.forEach((t, id) => {
    if (t.owner >= 0) { cells[t.owner] += map.territories[id].weight; owned[t.owner]++ }
  })
  for (const e of state.empires) {
    if (e.alive && owned[e.id] === 0) {
      e.alive = false
      e.army = 0
      state.invasions = state.invasions.filter((i) => i.attacker !== e.id)
      pushEvent(state, 'eliminated', e.id, e.hitBy, -1)
    }
  }
  const alive = state.empires.filter((e) => e.alive)
  const lead = state.empires.reduce((a, e) => (cells[e.id] > cells[a.id] ? e : a), state.empires[0])
  if (cells[lead.id] / map.totalWeight >= B.WIN_SHARE || alive.length === 1) {
    state.over = true
    state.winner = alive.length === 1 ? alive[0].id : lead.id
    pushEvent(state, 'victory', state.winner, -1, -1)
  } else if (!state.empires[0].alive && !state.over) {
    // Player is out; the match keeps simulating so they can watch, but is flagged over only on a winner.
  }
}

/** Advance the world by one fixed step. */
export function step(state: GameState, map: MapData, dt = B.STEP) {
  if (state.over) return
  state.time += dt
  const income = new Array(state.empires.length).fill(0)
  const pop = new Array(state.empires.length).fill(0)
  for (let id = 0; id < state.territories.length; id++) {
    const t = state.territories[id]
    if (t.owner < 0) continue
    const max = maxPopOf(t.basePop, t.cities)
    t.pop += (max - t.pop) * B.POP_GROWTH * dt
    const target = t.pop * B.GARRISON_SHARE * (1 + B.FORT_GARRISON * t.fort)
    t.garrison += (target - t.garrison) * (t.garrison < target ? B.GARRISON_REGEN : 0.015) * dt
    income[t.owner] += t.pop * B.POP_INCOME + t.cities * B.CITY_INCOME
    pop[t.owner] += t.pop
  }
  for (const e of state.empires) {
    if (!e.alive) continue
    e.money += income[e.id] * e.incomeMul * dt
    const cap = pop[e.id] * B.ARMY_SHARE * e.armyMul
    e.army += (cap - e.army) * (e.army < cap ? B.ARMY_REGEN : 0.02) * dt
  }
  fight(state, dt)
  checkEnd(state, map)
  for (const e of state.empires) {
    if (e.alive && !e.isPlayer && state.time >= e.thinkAt) {
      const p = AI[state.config.difficulty]
      aiThink(state, map, e.id)
      e.thinkAt = state.time + p.interval * (0.8 + 0.4 * draw(state))
    }
  }
}
