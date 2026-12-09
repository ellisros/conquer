import type { World } from '../world/types'
import type { EmpireStats, GameState } from './types'

export function computeStats(state: GameState, world: World): EmpireStats[] {
  return state.empires.map((e) => ({ pixels: e.pixels, share: e.pixels / world.landCount }))
}
