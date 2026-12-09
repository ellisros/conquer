import type { MapData } from '../maps/types'
import { B, maxPopOf } from './balance'
import type { EmpireStats, GameState } from './types'

export function computeStats(state: GameState, map: MapData): EmpireStats[] {
  const out: EmpireStats[] = state.empires.map(() => ({ territories: 0, cells: 0, share: 0, pop: 0, maxPop: 0, income: 0, garrison: 0 }))
  state.territories.forEach((t, id) => {
    if (t.owner < 0) return
    const s = out[t.owner]
    s.territories++
    s.cells += map.territories[id].weight
    s.pop += t.pop
    s.maxPop += maxPopOf(t.basePop, t.cities)
    s.garrison += t.garrison
    s.income += t.pop * B.POP_INCOME + t.cities * B.CITY_INCOME
  })
  state.empires.forEach((e, i) => {
    out[i].share = out[i].cells / map.totalWeight
    out[i].income *= e.incomeMul
  })
  return out
}
