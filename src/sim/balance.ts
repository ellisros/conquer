import type { Fx } from './mods'
import type { BuildingType, Difficulty, Persona, Weapon } from './types'

/** All tunable numbers live here. Times are game-seconds, distances are world pixels. */
export const B = {
  STEP: 0.1,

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

  // pixel warfare: capture speed in pixels/second =
  //   RATE_COEF * troops^RATE_EXP, x (front / FRONT_REF)^FRONT_EXP into free land, x ENEMY_SPEED when fighting
  // so a bigger army is clearly faster, and a big country's long border doesn't settle at a crawl.
  // Wars skip the front term: they stay as long as the armies, not the borders, make them.
  RATE_COEF: 1.11,
  RATE_EXP: 0.65,
  /** frontier pixels of a fresh spawn disc's border, roughly */
  FRONT_REF: 64,
  FRONT_EXP: 0.35,
  /** taking defended land is slower than settling empty land: wars last long enough to answer */
  ENEMY_SPEED: 0.34,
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
  /** barracks: training speed per barracks, capped */
  BARRACKS_TRAIN: 0.15,
  BARRACKS_MAX: 0.6,
  /** air defence: protected radius and reload after each shot */
  SAM_RADIUS: 90,
  SAM_RELOAD: 9,
  /** silos: reload after a launch; missiles fly this many px/s (never under MISSILE_MIN_FLIGHT s) */
  SILO_RELOAD: 18,
  MISSILE_SPEED: 95,
  MISSILE_MIN_FLIGHT: 3,
  /** seconds a bomb crater stays radioactive */
  FALLOUT: 75,
  DEMOLISH_REFUND: 0.5,
  /** each building level adds this much of the building's base effect */
  LEVEL_POWER: 0.6,
  /** upgrade price = base * UPGRADE_COST * UPGRADE_GROWTH^(level - 1) * (1 + owned * UPGRADE_CROWD) */
  UPGRADE_CROWD: 0.2,
  UPGRADE_COST: 1.1,
  UPGRADE_GROWTH: 1.9,
  FORTRESS_RADIUS: 38,
  FORTRESS_DEFENCE: 1.3,
  /** alliances: length, and opinion needed before one is considered */
  ALLY_TIME: 420,
  ALLY_OPINION: 20,
  POLICY_WAIT: 25,
  /** seconds between samples of the land graph */
  HISTORY_EVERY: 10,
  /** giants are hard to run: past SPRAWL_FROM of the world's land, each extra share costs this many times as much tax, training and speed */
  SPRAWL_FROM: 0.1,
  SPRAWL: 1.5,
  /** treasury interest never pays more than this per second */
  INTEREST_MAX: 40,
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
export const PERSONA: Record<Persona, { label: string; blurb: string; army: number; aggro: number; build: Partial<Record<BuildingType, number>>; /** research branch they favour */ study: string }> = {
  warlord: { label: 'Warlord', blurb: 'Big army, picks fights', army: 0.5, aggro: 1.5, build: { city: 1, factory: 0.6, port: 0.6, post: 0.8, barracks: 2, sam: 0.7, silo: 1.6, hq: 2, hospital: 1.5 }, study: 'Warfare' },
  builder: { label: 'Builder', blurb: 'Grows cities and industry', army: 0.28, aggro: 0.7, build: { city: 1.6, factory: 1.8, port: 0.8, post: 0.8, barracks: 0.6, sam: 1.2, silo: 0.7, farm: 1.6, plant: 2, university: 1.5 }, study: 'Economy' },
  trader: { label: 'Trader', blurb: 'Lives off its ports', army: 0.3, aggro: 0.8, build: { city: 1, factory: 1, port: 2.5, post: 0.6, barracks: 0.6, sam: 1, silo: 0.6, market: 2, bank: 2, shipyard: 1.5 }, study: 'Navy' },
  turtle: { label: 'Turtle', blurb: 'Fortifies and waits', army: 0.42, aggro: 0.5, build: { city: 1.1, factory: 1, port: 0.5, post: 2.4, barracks: 0.8, sam: 2, silo: 0.5, fortress: 2.5, radar: 2 }, study: 'Fortification' },
  opportunist: { label: 'Opportunist', blurb: 'Preys on the weak', army: 0.36, aggro: 1.1, build: { city: 1, factory: 1, port: 1, post: 1, barracks: 1.2, sam: 0.8, silo: 1.2, arsenal: 1.5, hq: 1.5 }, study: 'Intrigue' },
}

export type BuildingGroup = 'Economy' | 'Military' | 'Strategic'

export interface BuildingInfo {
  name: string
  group: BuildingGroup
  /** national bonus per building (counted by level), and how many levels' worth can count */
  fx?: Fx
  cap?: number
  base: number
  growth: number
  blurb: string
  key: string
}

export const BUILDINGS: Record<BuildingType, BuildingInfo> = {
  city: { name: 'City', group: 'Economy', base: 250, growth: 1.3, key: 'C', blurb: `Raises maximum population by ${B.CITY_POP.toLocaleString()}. More population means more troops and gold.` },
  factory: { name: 'Factory', group: 'Economy', base: 400, growth: 1.35, key: 'F', blurb: `+${B.FACTORY_INCOME} gold/s (−${B.FACTORY_UPKEEP} upkeep). Builds railroads to nearby cities, ports and factories; each rail link speeds troop recovery and conquest by ${B.RAIL_PER_LINK * 100}% (max ${B.RAIL_MAX * 100}%).` },
  port: { name: 'Port', group: 'Economy', base: 300, growth: 1.3, key: 'P', blurb: 'Coast only. Sends trade ships to other ports for gold (more for foreign ports and long routes) and adds a troop boat to your fleet.' },
  post: { name: 'Defence post', group: 'Military', base: 200, growth: 1.25, key: 'D', blurb: `Guards a ${B.POST_RADIUS}px radius: attackers pay more per pixel there, and it fires back at invaders. Posts support each other.` },
  barracks: { name: 'Barracks', group: 'Military', base: 350, growth: 1.35, key: 'B', blurb: `Trains troops ${B.BARRACKS_TRAIN * 100}% faster (up to +${B.BARRACKS_MAX * 100}% with several).` },
  sam: { name: 'Air defence', group: 'Strategic', base: 900, growth: 1.4, key: 'A', blurb: `Shoots at enemy missiles aimed within ${B.SAM_RADIUS}px, then reloads for ${B.SAM_RELOAD}s. Big warheads are harder to hit; several sites cover each other.` },
  silo: { name: 'Missile silo', group: 'Strategic', base: 1400, growth: 1.5, key: 'S', blurb: `Launches missile strikes and nuclear bombs anywhere on the map. Reloads ${B.SILO_RELOAD}s after each launch; more silos, more launches.` },
  farm: { name: 'Farm', group: 'Economy', base: 220, growth: 1.22, key: 'Z', fx: { pop: 0.015 }, cap: 10, blurb: 'Feeds a bigger population everywhere in your country.' },
  market: { name: 'Market', group: 'Economy', base: 380, growth: 1.3, key: 'Y', fx: { tax: 0.03, trade: 0.1 }, cap: 6, blurb: 'Shops and stalls: more taxes and richer trade.' },
  bank: { name: 'Bank', group: 'Economy', base: 600, growth: 1.4, key: 'K', fx: { interest: 0.012 }, cap: 6, blurb: `Pays interest on the gold you save, up to ${B.INTEREST_MAX}/s.` },
  university: { name: 'University', group: 'Economy', base: 500, growth: 1.4, key: 'U', fx: { study: 0.3 }, cap: 6, blurb: 'Scholars finish your research sooner.' },
  plant: { name: 'Power plant', group: 'Economy', base: 700, growth: 1.4, key: 'I', fx: { factory: 0.15, rail: 0.1 }, cap: 4, blurb: 'Electrifies industry and railways. Joins the rail network.' },
  monument: { name: 'Monument', group: 'Economy', base: 500, growth: 1.5, key: '', fx: { growth: 0.1, guard: 0.02 }, cap: 5, blurb: 'A proud people settles down, and stands its ground.' },
  hospital: { name: 'Hospital', group: 'Military', base: 450, growth: 1.35, key: 'J', fx: { heal: 0.04 }, cap: 5, blurb: 'Wounded attackers recover and return to your army.' },
  fortress: { name: 'Fortress', group: 'Military', base: 650, growth: 1.35, key: 'W', blurb: `Thick walls: attackers pay ${B.FORTRESS_DEFENCE * 100}% more within ${B.FORTRESS_RADIUS}px. Does not shoot.` },
  shipyard: { name: 'Shipyard', group: 'Military', base: 450, growth: 1.35, key: 'X', fx: { boats: 1, sail: 0.1 }, cap: 5, blurb: 'Coast only. More and faster troop boats.' },
  hq: { name: 'War college', group: 'Military', base: 800, growth: 1.45, key: 'L', fx: { speed: 0.03, cost: -0.015 }, cap: 4, blurb: 'Better officers: quicker, cheaper conquest.' },
  radar: { name: 'Radar', group: 'Strategic', base: 700, growth: 1.4, key: '', fx: { sam: 0.12, reach: 0.06 }, cap: 4, blurb: 'Guides air defence and extends its reach.' },
  arsenal: { name: 'Arsenal', group: 'Strategic', base: 1000, growth: 1.5, key: '', fx: { rocket: -0.06, reload: -0.08 }, cap: 5, blurb: 'Cheaper missiles and faster silos.' },
}

export interface WeaponInfo {
  name: string; cost: number; radius: number; key: string; blurb: string
  /** chance one air-defence shot downs it */
  hit: number
  /** share of the land inside that burns back to unclaimed: 1 = solid ground zero with a patchy rim */
  burn: number
  /** army / population losses, as multiples of the share of the country that was hit */
  kill: number
  popKill: number
  /** share of the soldiers fighting inside who die */
  maul: number
  buildings: 'all' | 'military' | 'none'
  /** seconds buildings inside stay knocked out */
  emp?: number
  /** how long the ground stays unusable, as a share of B.FALLOUT; also keeps the hole from being annexed */
  fallout?: number
  /** splits into `count` warheads of another kind over `spread` px */
  split?: { into: Weapon; count: number; spread: number }
  /** fixed flight time */
  flight?: number
  /** explosion size and sound: 0 small, 1 big, 2 enormous */
  size: 0 | 1 | 2
  tint?: string
}

export const WEAPON_INFO: Record<Weapon, WeaponInfo> = {
  strike: { name: 'Missile strike', cost: 300, radius: 6, key: 'Q', hit: 0.75, burn: 0, kill: 3, popKill: 0, maul: 0.4, buildings: 'all', size: 0, blurb: 'Precision hit: destroys buildings and kills troops in a small area, and mauls any army fighting there. Leaves the land standing.' },
  atom: { name: 'Atom bomb', cost: 1200, radius: 16, key: 'E', hit: 0.55, burn: 1, kill: 2, popKill: 1.5, maul: 0.7, buildings: 'all', fallout: 1, size: 1, blurb: 'Wipes out land, buildings, people and nearby armies. Ground zero becomes unclaimed land.' },
  hydrogen: { name: 'Hydrogen bomb', cost: 5000, radius: 38, key: 'R', hit: 0.35, burn: 1, kill: 2, popKill: 1.5, maul: 1, buildings: 'all', fallout: 1, size: 2, blurb: 'A city-killer: devastates a huge area. Hard for air defence to stop.' },
  cluster: { name: 'Cluster missile', cost: 1000, radius: 24, key: '5', hit: 0.75, burn: 0, kill: 3, popKill: 0, maul: 0.4, buildings: 'all', size: 0, split: { into: 'strike', count: 6, spread: 24 }, blurb: 'Six precision strikes scattered over one area. Air defence has to stop each of them.' },
  buster: { name: 'Bunker buster', cost: 500, radius: 14, key: '6', hit: 0.4, burn: 0, kill: 1.5, popKill: 0, maul: 0.2, buildings: 'military', size: 0, blurb: 'Digs out posts, fortresses, barracks, air defence and silos. Hard to intercept.' },
  emp: { name: 'EMP missile', cost: 800, radius: 48, key: '7', hit: 0.5, burn: 0, kill: 0, popKill: 0, maul: 0, buildings: 'none', emp: 30, size: 1, tint: '#7fd3ff', blurb: 'Every building in a wide area stops working for 30 s: no posts, no air defence, no silos.' },
  neutron: { name: 'Neutron bomb', cost: 2200, radius: 26, key: '8', hit: 0.5, burn: 0, kill: 4, popKill: 3, maul: 1, buildings: 'none', size: 1, tint: '#d8a0ff', blurb: 'Kills armies and people but leaves land and buildings standing, ready to be taken.' },
  fire: { name: 'Firestorm', cost: 900, radius: 24, key: '9', hit: 0.6, burn: 0.55, kill: 1.5, popKill: 1, maul: 0.5, buildings: 'all', fallout: 0.35, size: 1, tint: '#ff7a2f', blurb: 'Burns more than half of a wide area. The ground cools quickly, so it can be resettled soon.' },
  airdrop: { name: 'Paratroopers', cost: 700, radius: 5, key: '0', hit: 0.45, burn: 0, kill: 0, popKill: 0, maul: 0, buildings: 'none', size: 0, blurb: 'Drops the troops you would send in an attack behind enemy lines. If the plane is shot down, they are lost.' },
  laser: { name: 'Orbital laser', cost: 3000, radius: 10, key: '', hit: 0, burn: 1, kill: 2, popKill: 1, maul: 0.8, buildings: 'all', flight: 0.4, fallout: 0.35, size: 1, tint: '#7dffea', blurb: 'Hits at the speed of light. Nothing can stop it.' },
  mirv: { name: 'MIRV', cost: 12000, radius: 60, key: '', hit: 0.55, burn: 1, kill: 2, popKill: 1.5, maul: 0.7, buildings: 'all', fallout: 1, size: 2, split: { into: 'atom', count: 8, spread: 58 }, blurb: 'Eight atomic warheads in one launch, spread over a whole region.' },
}

export const MILITARY = new Set<BuildingType>(['post', 'fortress', 'barracks', 'sam', 'silo', 'radar', 'arsenal', 'hq'])
/** Weapons a test ban forbids. */
export const NUKES = new Set<Weapon>(['atom', 'hydrogen', 'fire', 'laser', 'mirv', 'neutron'])

/** How many level-1 buildings one of this level is worth. */
export const levelPower = (level: number) => 1 + (level - 1) * B.LEVEL_POWER

export const buildingCost = (type: BuildingType, owned: number) => Math.round(BUILDINGS[type].base * BUILDINGS[type].growth ** owned)

/** Pixels per second a force of this size can capture. */
export const captureRate = (troops: number, enemy = false, front: number = B.FRONT_REF) =>
  B.RATE_COEF * Math.max(0, troops) ** B.RATE_EXP * (enemy ? B.ENEMY_SPEED : (Math.max(1, front) / B.FRONT_REF) ** B.FRONT_EXP)

export interface AiProfile {
  interval: number
  maxAttacks: number
  reserve: number
  incomeMul: number
  armyMul: number
  aggression: number
  /** chance per thought of working on research, policies and upgrades */
  learn: number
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
  /** appetite for silos and missiles (0 = never) */
  nukes: number
}

export const AI: Record<Difficulty, AiProfile> = {
  easy: { interval: 4, maxAttacks: 1, reserve: 0.4, incomeMul: 0.75, armyMul: 0.8, aggression: 0.4, learn: 0.03, blunder: 0.35, idle: 0.3, hunt: 0.4, commit: 0.35, trigger: 0.8, minRatio: 2.6, gang: 1, peace: 180, playerDefence: 1.4, pile: 1, nukes: 0.2 },
  normal: { interval: 2.2, maxAttacks: 2, reserve: 0.25, incomeMul: 1, armyMul: 1, aggression: 0.8, learn: 0.08, blunder: 0.1, idle: 0.05, hunt: 0.8, commit: 0.5, trigger: 0.6, minRatio: 1.5, gang: 1.4, peace: 90, playerDefence: 1.1, pile: 3, nukes: 0.7 },
  hard: { interval: 1.4, maxAttacks: 3, reserve: 0.18, incomeMul: 1.15, armyMul: 1.15, aggression: 1, learn: 0.35, blunder: 0.04, idle: 0, hunt: 1.2, commit: 0.58, trigger: 0.5, minRatio: 1.2, gang: 1.8, peace: 60, playerDefence: 1, pile: 4, nukes: 1.1 },
  expert: { interval: 1, maxAttacks: 4, reserve: 0.12, incomeMul: 1.25, armyMul: 1.2, aggression: 1.2, learn: 1, blunder: 0, idle: 0, hunt: 1.5, commit: 0.6, trigger: 0.45, minRatio: 1, gang: 2, peace: 30, playerDefence: 1, pile: 99, nukes: 1.4 },
}
