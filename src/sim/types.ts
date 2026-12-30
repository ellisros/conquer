import type { ModeId } from './content'
import type { Fx as ModFx, Mods } from './mods'
import type { MinHeap } from './path'

export type Difficulty = 'easy' | 'normal' | 'hard' | 'expert'
export const BUILDING_TYPES = ['city', 'factory', 'port', 'post', 'barracks', 'sam', 'silo', 'farm', 'market', 'bank', 'university', 'hospital', 'fortress', 'shipyard', 'plant', 'hq', 'radar', 'monument', 'arsenal'] as const
export type BuildingType = (typeof BUILDING_TYPES)[number]
export const perType = <T,>(make: (t: BuildingType) => T) => Object.fromEntries(BUILDING_TYPES.map((t) => [t, make(t)])) as Record<BuildingType, T>
export const MAX_LEVEL = 5

/** Infrastructure that joins the rail network (military sites stay off it). */
export const RAILED = new Set<BuildingType>(['city', 'factory', 'port', 'plant'])

/** Silo-launched weapons. Events store an index into this list, so only append. */
export const WEAPONS = ['strike', 'atom', 'hydrogen', 'cluster', 'buster', 'emp', 'neutron', 'fire', 'airdrop', 'laser', 'mirv'] as const
export type Weapon = (typeof WEAPONS)[number]

export interface MatchConfig {
  worldId: string
  /** drives the random world, country placement and every AI roll */
  seed: number
  startX: number
  startY: number
  playerName: string
  aiCount: number
  difficulty: Difficulty
  speed: number
  /** the rest is optional so older saves still load */
  mode?: ModeId
  trait?: string
  mutators?: string[]
  color?: string
  /** scenario id, or "daily:YYYY-MM-DD" */
  scenario?: string
}

/** A timed effect on one country (world events, spies). */
export interface Buff { id: string; name: string; good: boolean; until: number; fx: ModFx }

/** What the player lets the ministers do on their own. */
export interface Auto { build: boolean; upgrade: boolean; research: boolean; expand: boolean }

export type Persona = 'warlord' | 'builder' | 'trader' | 'turtle' | 'opportunist'

export interface Empire {
  id: number
  name: string
  color: string
  isPlayer: boolean
  alive: boolean
  gold: number
  troops: number
  pop: number
  maxPop: number
  /** troops the empire is training toward: pop * armyShare */
  troopCap: number
  /** share of the population serving as troops; the rest work and earn gold */
  armyShare: number
  /** troops currently away in attacks and boats */
  away: number
  /** gold per second, net of upkeep (refreshed every step) */
  income: number
  railBoost: number
  pixels: number
  sx: number
  sy: number
  /** owned pixels that touch a pixel of another owner (or water) */
  edge: number[]
  incomeMul: number
  armyMul: number
  thinkAt: number
  hitBy: number
  hitAt: number
  /** last country that broke a treaty with this one (-1 none) */
  betrayedBy: number
  counts: Record<BuildingType, number>
  /** working buildings by type, weighted by level (disabled ones count 0) */
  power: Record<BuildingType, number>
  trait: string
  techs: string[]
  research: { id: string; left: number; total: number } | null
  policies: string[]
  /** when policies may change again */
  policyAt: number
  buffs: Buff[]
  /** all bonuses added up; refreshed once a second and whenever something changes */
  mods: Mods
  /** how this country feels about the player, -100..100 */
  opinion: number
  upgrades: number
  opsWon: number
  /** per spy operation: when it is available again */
  opsAt: Record<string, number>
  auto: Auto
  /** missiles fired / shot down by this empire's air defence */
  launched: number
  intercepts: number
  persona: Persona
  /** countries this empire finished off */
  kills: number
  tradeGold: number
  /** index into RANKS */
  rank: number
  /** best land share reached */
  peak: number
  landings: number
  pockets: number
}

export interface Building {
  id: number
  type: BuildingType
  owner: number
  x: number
  y: number
  t0: number
  /** 1..MAX_LEVEL */
  level: number
  /** knocked out (EMP, blackout) until this time */
  off: number
  /** defence post state */
  nextShot: number
  threatT: number
  threatX: number
  threatY: number
  /** port state */
  nextShip: number
}

/** A missile in flight from a silo to its target. Position follows from time. */
export interface Missile {
  id: number
  owner: number
  weapon: Weapon
  x0: number
  y0: number
  x1: number
  y1: number
  t0: number
  dur: number
  /** air defence has had its chance at it */
  checked: boolean
  /** paratroopers aboard */
  troops?: number
}

export interface Rail {
  id: number
  owner: number
  a: number
  b: number
  /** flat x,y polyline in world pixels */
  pts: number[]
  len: number
  t0: number
  dur: number
  broken: boolean
}

export interface Ship {
  id: number
  owner: number
  from: number
  to: number
  route: number[]
  len: number
  dist: number
  x: number
  y: number
  angle: number
}

/** Troop transport crossing water to land an invasion. */
export interface Boat {
  id: number
  owner: number
  /** empire id the troops will attack on landing, -1 = unclaimed land */
  target: number
  troops: number
  route: number[]
  len: number
  dist: number
  x: number
  y: number
  angle: number
  /** landing pixel */
  lx: number
  ly: number
}

export interface Goal {
  id: number
  kind: 'land' | 'build' | 'conquer' | 'trade' | 'share' | 'boat' | 'pocket' | 'tech' | 'upgrade' | 'policy' | 'spy' | 'ally' | 'launch' | 'pop' | 'army'
  /** building type for 'build' */
  type?: BuildingType
  target: number
  reward: number
  text: string
  done: boolean
  /** game time it was completed (kept on screen briefly) */
  doneAt?: number
}

export interface Attack {
  id: number
  /** empire id */
  attacker: number
  /** empire id, -1 = unclaimed land */
  target: number
  troops: number
  startTroops: number
  captured: number
  fx: number
  fy: number
  acc: number
  /** smoothed centre and spread of recent captures: where the front is, drawn as an area */
  lx: number
  ly: number
  lr: number
  /* runtime only (rebuilt on load) */
  heap?: MinHeap
  /** best key each queued pixel was pushed with */
  queued?: Map<number, number>
  reseedAt?: number
}

export type GameEventKind = 'attack' | 'attackEnd' | 'eliminated' | 'victory' | 'trade' | 'built' | 'annex' | 'boat' | 'landed' | 'goal' | 'rank' | 'loot' | 'pact' | 'pactEnd' | 'offer' | 'betrayal' | 'launch' | 'intercept' | 'blast' | 'tech' | 'happening' | 'spy' | 'spied' | 'ally' | 'aid' | 'upgrade' | 'plunder'

/** A peace treaty between two countries, symmetric. Allies also join each other's wars. */
export interface Pact { a: number; b: number; until: number; ally?: boolean }
/** An AI asking the player for peace, open until `until`. */
export interface PeaceOffer { from: number; to: number; until: number }

export interface GameEvent {
  seq: number
  t: number
  kind: GameEventKind
  a: number
  b: number
  /** gold for trade/loot/goal, building type index for built, pixels for annex, rank index for rank */
  n: number
  /** where it happened (annex, landed), -1 if nowhere in particular */
  x?: number
  y?: number
}

export type Fx =
  | { k: 'shot'; x0: number; y0: number; x1: number; y1: number; c: number }
  /** trade ship docked: c = ship owner, p = partner (-1 none) */
  | { k: 'gold'; x: number; y: number; n: number; c: number; p: number }
  /** a pocket of land collapsed into the encircling empire */
  | { k: 'annex'; x: number; y: number; n: number; c: number }
  /** an empire's last land fell */
  | { k: 'fall'; x: number; y: number; c: number }
  /** a warhead went off: r = blast radius, c = launcher, w = weapon index */
  | { k: 'blast'; x: number; y: number; r: number; c: number; w: number; tint?: string }
  /** air defence shot a missile down at (x, y) */
  | { k: 'intercept'; x: number; y: number }
  /** a building was upgraded */
  | { k: 'level'; x: number; y: number; c: number }

export interface GameState {
  worldId: string
  config: MatchConfig
  time: number
  rng: number
  nextId: number
  nextSeq: number
  /** empire id + 1 per pixel, 0 = unclaimed or water */
  owner: Uint8Array
  edgePos: Int32Array
  empires: Empire[]
  attacks: Attack[]
  buildings: Building[]
  /** runtime index: defence posts per empire */
  postsBy: Building[][]
  /** runtime index: buildings by 16px grid cell */
  bgrid: Map<number, Building[]>
  /** runtime index: buildings by id and by type */
  byId: Map<number, Building>
  byType: Record<BuildingType, Building[]>
  rails: Rail[]
  ships: Ship[]
  boats: Boat[]
  pacts: Pact[]
  missiles: Missile[]
  /** fallout zones left by bombs: unclaimed holes here don't collapse into the surrounding country */
  craters: { x: number; y: number; r: number; until: number }[]
  offers: PeaceOffer[]
  /** last peace request per (from, to), for the retry cooldown */
  asks: { from: number; to: number; t: number }[]
  /** the player's active objectives */
  goals: Goal[]
  goalsDone: number
  /** next rung of the ladder for each lane of goals */
  goalNext: number[]
  /** land pixels in the world */
  landCount: number
  /** when the next world event strikes */
  nextHappening: number
  /** countries the player refuses to trade with */
  embargo: number[]
  /** king of the hill: the zone, who leads it, and seconds held per empire */
  hill: { x: number; y: number; r: number; by: number; held: Record<number, number> } | null
  /** pixels held per empire, sampled every HISTORY_EVERY seconds */
  history: number[][]
  events: GameEvent[]
  /** transient visual effects, drained by the renderer */
  fx: Fx[]
  /** pixels whose owner changed since the renderer last looked */
  changed: number[]
  fullRepaint: boolean
  over: boolean
  winner: number
}

export interface EmpireStats {
  pixels: number
  share: number
}
