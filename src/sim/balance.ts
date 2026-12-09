import type { Difficulty } from './types'

/** All tunable numbers live here. Money is per game-second. */
export const B = {
  STEP: 0.1,
  WIN_SHARE: 0.6,
  MAX_CITIES: 5,
  MAX_FORT: 3,
  CITY_POP: 0.3, // + share of basePop per city
  CITY_INCOME: 1.5,
  POP_INCOME: 0.0015,
  CITY_COST: 400,
  CITY_COST_GROWTH: 1.7,
  FORT_COST: 200,
  FORT_COST_GROWTH: 1.6,
  FORT_DEFENCE: 0.25,
  FORT_GARRISON: 0.15,
  POP_GROWTH: 0.02,
  GARRISON_SHARE: 0.15,
  GARRISON_REGEN: 0.04,
  ARMY_SHARE: 0.3,
  ARMY_REGEN: 0.02,
  NEUTRAL_GARRISON: 0.15,
  START_MONEY: 300,
  START_POP: 0.6,
  /** kill rate of the Lanchester-style exchange per second */
  COMBAT_RATE: 0.06,
  SEA_PENALTY: 0.75,
  CAPTURE_POP_KEEP: 0.75,
  MIN_INVASION: 50,
  /** AIs hold their fire this long so the player can orient */
  AI_GRACE: 30,
}

export const basePopOf = (cells: number) => Math.round(3000 + 150 * Math.sqrt(cells))
export const cityCost = (cities: number) => Math.round(B.CITY_COST * B.CITY_COST_GROWTH ** cities)
export const fortCost = (fort: number) => Math.round(B.FORT_COST * B.FORT_COST_GROWTH ** fort)
export const maxPopOf = (basePop: number, cities: number) => basePop * (1 + B.CITY_POP * cities)
export const defenceMul = (fort: number) => 1 + B.FORT_DEFENCE * fort

export interface AiProfile {
  interval: number
  margin: number
  /** how much more than the bare minimum it sends */
  overkill: number
  maxInvasions: number
  reserve: number
  incomeMul: number
  armyMul: number
  aggression: number
  blunder: number
  idle: number
  /** extra appetite for the human player's land */
  hunt: number
}

export const AI: Record<Difficulty, AiProfile> = {
  easy: { interval: 4.5, margin: 1.5, overkill: 1.1, maxInvasions: 1, reserve: 0.35, incomeMul: 0.8, armyMul: 0.85, aggression: 0.5, blunder: 0.3, idle: 0.35, hunt: 1 },
  normal: { interval: 3, margin: 1.25, overkill: 1.4, maxInvasions: 2, reserve: 0.25, incomeMul: 1, armyMul: 1, aggression: 0.8, blunder: 0.12, idle: 0.12, hunt: 1 },
  hard: { interval: 1.8, margin: 1.15, overkill: 1.7, maxInvasions: 3, reserve: 0.2, incomeMul: 1.1, armyMul: 1.1, aggression: 1, blunder: 0.04, idle: 0, hunt: 1.2 },
  expert: { interval: 1, margin: 1.08, overkill: 2, maxInvasions: 4, reserve: 0.12, incomeMul: 1.25, armyMul: 1.2, aggression: 1.2, blunder: 0, idle: 0, hunt: 1.4 },
}
