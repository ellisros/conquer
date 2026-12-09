export type Difficulty = 'easy' | 'normal' | 'hard' | 'expert'

export interface MatchConfig {
  mapId: string
  /** drives the random world and every AI roll */
  seed: number
  startTerritory: number
  aiCount: number
  difficulty: Difficulty
  speed: number
}

export interface TerritoryState {
  /** empire id, -1 = unclaimed */
  owner: number
  pop: number
  /** population cap before cities */
  basePop: number
  garrison: number
  cities: number
  fort: number
}

export interface Empire {
  id: number
  name: string
  color: string
  isPlayer: boolean
  alive: boolean
  money: number
  army: number
  incomeMul: number
  armyMul: number
  thinkAt: number
  /** last empire that invaded us, and when */
  hitBy: number
  hitAt: number
}

export interface Invasion {
  id: number
  attacker: number
  target: number
  troops: number
  /** defender garrison when the fight began, for progress display */
  defStart: number
  /** own territory the army marches from (visual) */
  from: number
  sea: boolean
}

export type GameEventKind = 'invade' | 'conquer' | 'repelled' | 'eliminated' | 'victory'

export interface GameEvent {
  seq: number
  t: number
  kind: GameEventKind
  /** acting empire */
  a: number
  /** other empire, -1 = none / unclaimed */
  b: number
  territory: number
}

export interface GameState {
  mapId: string
  config: MatchConfig
  time: number
  rng: number
  nextId: number
  nextSeq: number
  territories: TerritoryState[]
  empires: Empire[]
  invasions: Invasion[]
  events: GameEvent[]
  over: boolean
  winner: number
}

export interface EmpireStats {
  territories: number
  cells: number
  share: number
  pop: number
  maxPop: number
  income: number
  garrison: number
}
