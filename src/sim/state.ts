import type { MapData } from '../maps/types'
import { AI, B, basePopOf, maxPopOf } from './balance'
import { draw } from './rng'
import type { Empire, GameState, MatchConfig } from './types'

const hex = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0')
export function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`
}

export const PLAYER_ID = 0
export const PLAYER_COLOR = '#3ddc97'

/** Spread AI starts across the map: each pick is the sampled candidate farthest from all existing starts. */
function pickStarts(map: MapData, state: GameState, taken: number[], count: number): number[] {
  const picks = [...taken]
  const out: number[] = []
  const pool = map.territories.map((t) => t.id).filter((id) => !taken.includes(id))
  while (out.length < count && pool.length) {
    let best = -1, bestD = -1
    for (let k = 0; k < 24; k++) {
      const id = pool[Math.floor(draw(state) * pool.length)]
      const t = map.territories[id]
      let d = Infinity
      for (const p of picks) d = Math.min(d, (t.cx - map.territories[p].cx) ** 2 + (t.cy - map.territories[p].cy) ** 2)
      if (d > bestD) { bestD = d; best = id }
    }
    picks.push(best); out.push(best)
    pool.splice(pool.indexOf(best), 1)
  }
  return out
}

export function maxAi(map: MapData): number {
  return Math.max(1, Math.min(40, map.territories.length - 1))
}

export function createGame(map: MapData, config: MatchConfig): GameState {
  const state: GameState = {
    mapId: map.id,
    config,
    time: 0,
    rng: (config.seed * 2654435761) >>> 0,
    nextId: 1,
    nextSeq: 1,
    territories: [],
    empires: [],
    invasions: [],
    events: [],
    over: false,
    winner: -1,
  }
  for (const t of map.territories) {
    const basePop = basePopOf(t.cells)
    state.territories.push({
      owner: -1,
      basePop,
      pop: basePop * 0.5,
      garrison: Math.max(40, basePop * B.NEUTRAL_GARRISON * (0.8 + 0.4 * draw(state))),
      cities: 0,
      fort: 0,
    })
  }
  const aiCount = Math.max(1, Math.min(config.aiCount, maxAi(map)))
  const starts = [config.startTerritory, ...pickStarts(map, state, [config.startTerritory], aiCount)]
  const mul = AI[config.difficulty]
  starts.forEach((tid, i) => {
    const player = i === 0
    const e: Empire = {
      id: i,
      name: player ? 'You' : map.territories[tid].name,
      color: player ? PLAYER_COLOR : hslToHex((i * 137.508 + 20) % 360, 0.62, 0.55),
      isPlayer: player,
      alive: true,
      money: B.START_MONEY,
      army: 0,
      incomeMul: player ? 1 : mul.incomeMul,
      armyMul: player ? 1 : mul.armyMul,
      thinkAt: player ? Infinity : 1 + draw(state) * mul.interval,
      hitBy: -1,
      hitAt: -1e9,
    }
    state.empires.push(e)
    const t = state.territories[tid]
    t.owner = i
    t.pop = maxPopOf(t.basePop, 0) * B.START_POP
    t.garrison = t.pop * B.GARRISON_SHARE
    e.army = Math.max(500, t.pop * B.ARMY_SHARE * 0.6)
  })
  return state
}
