import type { BuildingType, Difficulty, Persona } from './types'

/** All tunable numbers live here. Times are game-seconds, distances are world pixels. */
export const B = {
  STEP: 0.1,
  WIN_SHARE: 0.4,

  // population & troops
  POP_PER_PIXEL: 6,
  START_POP: 0.6,
  /** starting disc radius in pixels (AI: ±2) */
  START_RADIUS: 7,
  POP_GROWTH: 0.022,
  /** default share of the population under arms (player slider 10-70%) */
  ARMY_SHARE: 0.35,
  /** troops trained per second as a share of population: refills an army in ~share/rate seconds */
  TRAIN_RATE: 0.012,
  /** gold per worker (population not under arms) per second */
  POP_INCOME: 0.0022,
  START_GOLD: 300,
  /** mercenaries: batch = share of population, price in gold per troop, never above this share armed */
  HIRE_BATCH: 0.08,
  HIRE_PRICE: 0.6,
  HIRE_CEILING: 0.75,

  // pixel warfare: capture speed in pixels/second = RATE_COEF * troops^RATE_EXP (x ENEMY_SPEED when fighting)
  RATE_COEF: 2.6,
  RATE_EXP: 0.48,
  /** taking defended land is slower than settling empty land: wars last long enough to answer */
  ENEMY_SPEED: 0.4,
  NEUTRAL_COST: 0.9,
  ENEMY_COST: 3.2,
  /** troops lost per captured pixel scale with the defender's troop density */
  DENSITY_COST: 2.4,
  KILL_RATIO: 0.5,
  MIN_ATTACK: 20,
  AI_GRACE: 30,
  /**
   * How hard a front leans toward the clicked point. The wave's outline becomes a conic with this
   * eccentricity: 0.3 grows ~1.9x faster toward the click than away, without a narrow bulge.
   */
  FOCUS_PULL: 0.3,
  /** troop boats: speed (px/s), how many at once (+1 per port), landing cost multiplier */
  BOAT_SPEED: 38,
  BOATS_BASE: 2,
  BOAT_MIN: 50,
  /** encircled pockets collapse into the surrounding empire (checked every POCKET_EVERY s) */
  POCKET_EVERY: 4,
  POCKET_MAX: 4000,
  /** share of a fallen empire's gold the conqueror takes */
  LOOT_SHARE: 1,
  /** peace treaties: length, and how long before asking the same country again */
  PACT_TIME: 180,
  PACT_RETRY: 45,

  // buildings
  MIN_SPACING: 6,
  CITY_POP: 1500,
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
  POST_SHOTS: 5,
  POST_SHOT_COST: 1.5,
  POST_DEFENCE: 0.6,
  POST_DEFENCE_MAX: 2,
  DEMOLISH_REFUND: 0.5,
}

/** Land-share titles; reaching one pays a bonus. */
export const RANKS = [
  { name: 'Settlement', share: 0, reward: 0 },
  { name: 'Province', share: 0.004, reward: 150 },
  { name: 'Kingdom', share: 0.015, reward: 400 },
  { name: 'Empire', share: 0.05, reward: 1200 },
  { name: 'Great Power', share: 0.12, reward: 3000 },
  { name: 'Superpower', share: 0.25, reward: 6000 },
]

/** AI temperaments: how much of the population they arm, how eager they are to fight, what they build. */
export const PERSONA: Record<Persona, { label: string; blurb: string; army: number; aggro: number; build: Record<BuildingType, number> }> = {
  warlord: { label: 'Warlord', blurb: 'Big army, picks fights', army: 0.5, aggro: 1.5, build: { city: 1, factory: 0.6, port: 0.6, post: 0.8 } },
  builder: { label: 'Builder', blurb: 'Grows cities and industry', army: 0.28, aggro: 0.7, build: { city: 1.6, factory: 1.8, port: 0.8, post: 0.8 } },
  trader: { label: 'Trader', blurb: 'Lives off its ports', army: 0.3, aggro: 0.8, build: { city: 1, factory: 1, port: 2.5, post: 0.6 } },
  turtle: { label: 'Turtle', blurb: 'Fortifies and waits', army: 0.42, aggro: 0.5, build: { city: 1.1, factory: 1, port: 0.5, post: 2.4 } },
  opportunist: { label: 'Opportunist', blurb: 'Preys on the weak', army: 0.36, aggro: 1.1, build: { city: 1, factory: 1, port: 1, post: 1 } },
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
  port: { name: 'Port', base: 300, growth: 1.3, key: 'P', blurb: 'Coast only. Sends trade ships to other ports for gold (more for foreign ports and long routes) and adds a troop boat to your fleet.' },
  post: { name: 'Defence post', base: 200, growth: 1.25, key: 'D', blurb: `Guards a ${B.POST_RADIUS}px radius: attackers pay more per pixel there, and it fires back at invaders. Posts support each other.` },
}

export const buildingCost = (type: BuildingType, owned: number) => Math.round(BUILDINGS[type].base * BUILDINGS[type].growth ** owned)

/** Pixels per second a force of this size can capture. */
export const captureRate = (troops: number, enemy = false) => B.RATE_COEF * Math.max(0, troops) ** B.RATE_EXP * (enemy ? B.ENEMY_SPEED : 1)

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
  /** seconds before this AI may attack the player (time to learn the ropes) */
  peace: number
  /** troop cost multiplier for AIs taking the player's land (home advantage) */
  playerDefence: number
  /** most AIs that may be attacking the player at the same time */
  pile: number
}

export const AI: Record<Difficulty, AiProfile> = {
  easy: { interval: 4, maxAttacks: 1, reserve: 0.4, incomeMul: 0.75, armyMul: 0.8, aggression: 0.4, blunder: 0.35, idle: 0.3, hunt: 0.4, commit: 0.35, trigger: 0.8, minRatio: 2.6, gang: 1, peace: 200, playerDefence: 1.5, pile: 1 },
  normal: { interval: 2.5, maxAttacks: 2, reserve: 0.3, incomeMul: 0.95, armyMul: 0.95, aggression: 0.65, blunder: 0.15, idle: 0.1, hunt: 0.6, commit: 0.45, trigger: 0.65, minRatio: 1.8, gang: 1.3, peace: 120, playerDefence: 1.25, pile: 2 },
  hard: { interval: 1.6, maxAttacks: 3, reserve: 0.2, incomeMul: 1.1, armyMul: 1.1, aggression: 0.9, blunder: 0.06, idle: 0, hunt: 1, commit: 0.55, trigger: 0.55, minRatio: 1.3, gang: 1.6, peace: 75, playerDefence: 1.1, pile: 3 },
  expert: { interval: 1, maxAttacks: 4, reserve: 0.12, incomeMul: 1.25, armyMul: 1.2, aggression: 1.2, blunder: 0, idle: 0, hunt: 1.5, commit: 0.6, trigger: 0.45, minRatio: 1, gang: 2, peace: 30, playerDefence: 1, pile: 99 },
}
