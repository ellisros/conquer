import type { BuildingType, Difficulty } from './types'

/** All tunable numbers live here. Times are game-seconds, distances are world pixels. */
export const B = {
  STEP: 0.1,
  WIN_SHARE: 0.4,

  // population & troops
  POP_PER_PIXEL: 4,
  START_POP: 0.55,
  /** starting disc radius in pixels (AI: ±2) */
  START_RADIUS: 7,
  POP_GROWTH: 0.015,
  TROOP_SHARE: 0.25,
  TROOP_REGEN: 0.02,
  POP_INCOME: 0.002,
  START_GOLD: 300,

  // pixel warfare: capture speed in pixels/second = RATE_COEF * troops^RATE_EXP
  RATE_COEF: 1.2,
  RATE_EXP: 0.55,
  NEUTRAL_COST: 0.5,
  ENEMY_COST: 1.8,
  /** troops lost per captured pixel scale with the defender's troop density */
  DENSITY_COST: 1.2,
  KILL_RATIO: 0.7,
  MIN_ATTACK: 20,
  AI_GRACE: 30,
  FOCUS_PULL: 0.5,
  /** how far a port lets troops land across open water */
  AMPHIBIOUS_RANGE: 90,
  AMPHIBIOUS_COST: 2,

  // buildings
  MIN_SPACING: 6,
  CITY_POP: 2000,
  FACTORY_INCOME: 3.5,
  FACTORY_UPKEEP: 0.5,
  RAIL_PER_LINK: 0.1,
  RAIL_MAX: 0.5,
  RAIL_SPEED: 30,
  RAIL_RANGE: 420,
  PORT_SHIP_INTERVAL: 14,
  SHIP_SPEED: 45,
  TRADE_BASE: 15,
  TRADE_PER_PX: 0.04,
  TRADE_PARTNER_SHARE: 0.6,
  POST_RADIUS: 60,
  POST_INTERVAL: 2,
  POST_SHOTS: 6,
  POST_SHOT_COST: 1.5,
  POST_DEFENCE: 0.6,
  POST_DEFENCE_MAX: 2,
  DEMOLISH_REFUND: 0.5,
}

export interface BuildingInfo {
  name: string
  base: number
  growth: number
  blurb: string
  key: string
}

export const BUILDINGS: Record<BuildingType, BuildingInfo> = {
  city: { name: 'City', base: 250, growth: 1.3, key: 'C', blurb: `Raises maximum population by ${B.CITY_POP.toLocaleString()}. More population means more troops and gold.` },
  factory: { name: 'Factory', base: 400, growth: 1.35, key: 'F', blurb: `+${B.FACTORY_INCOME} gold/s (−${B.FACTORY_UPKEEP} upkeep). Builds railroads to nearby cities, ports and factories; each rail link speeds troop recovery and conquest by ${B.RAIL_PER_LINK * 100}% (max ${B.RAIL_MAX * 100}%).` },
  port: { name: 'Port', base: 300, growth: 1.3, key: 'P', blurb: 'Coast only. Sends trade ships to other ports for gold (more with foreign ports and long routes) and lets troops land across open water.' },
  post: { name: 'Defence post', base: 200, growth: 1.25, key: 'D', blurb: `Guards a ${B.POST_RADIUS}px radius: attackers pay more per pixel there, and it fires back at invaders. Posts support each other.` },
}

export const buildingCost = (type: BuildingType, owned: number) => Math.round(BUILDINGS[type].base * BUILDINGS[type].growth ** owned)

/** Pixels per second a force of this size can capture. */
export const captureRate = (troops: number) => B.RATE_COEF * Math.max(0, troops) ** B.RATE_EXP

export interface AiProfile {
  interval: number
  maxAttacks: number
  reserve: number
  incomeMul: number
  armyMul: number
  aggression: number
  blunder: number
  idle: number
  hunt: number
  /** share of troops sent when attacking */
  commit: number
  /** attack once troops reach this share of the cap */
  trigger: number
  /** least own/enemy troop ratio worth attacking */
  minRatio: number
  /** multiplier for ganging up on a runaway leader */
  gang: number
}

export const AI: Record<Difficulty, AiProfile> = {
  easy: { interval: 4, maxAttacks: 1, reserve: 0.4, incomeMul: 0.85, armyMul: 0.9, aggression: 0.5, blunder: 0.35, idle: 0.3, hunt: 0.8, commit: 0.35, trigger: 0.8, minRatio: 2, gang: 1 },
  normal: { interval: 2.5, maxAttacks: 2, reserve: 0.3, incomeMul: 1, armyMul: 1, aggression: 0.8, blunder: 0.15, idle: 0.1, hunt: 1, commit: 0.45, trigger: 0.6, minRatio: 1.4, gang: 1.3 },
  hard: { interval: 1.6, maxAttacks: 3, reserve: 0.2, incomeMul: 1.1, armyMul: 1.1, aggression: 1, blunder: 0.06, idle: 0, hunt: 1.25, commit: 0.55, trigger: 0.5, minRatio: 1.15, gang: 1.6 },
  expert: { interval: 1, maxAttacks: 4, reserve: 0.12, incomeMul: 1.25, armyMul: 1.2, aggression: 1.2, blunder: 0, idle: 0, hunt: 1.5, commit: 0.6, trigger: 0.45, minRatio: 1, gang: 2 },
}
