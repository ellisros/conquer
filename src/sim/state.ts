import type { World } from '../world/types'
import { AI, B, PERSONA } from './balance'
import { POLICIES, TRAITS } from './content'
import { firstHappening } from './happenings'
import { baseMods } from './mods'
import { placeHill } from './modes'
import { hasRule, refreshMods } from './nation'
import { initGoals } from './goals'
import { placeBuilding, reindexBuildings } from './buildings'
import { draw } from './rng'
import { N4, inBounds, setOwner } from './territory'
import { perType, type Empire, type GameState, type MatchConfig, type Persona } from './types'

const PERSONAS = Object.keys(PERSONA) as Persona[]

export const PLAYER_ID = 0
/** owner is a Uint8Array (empire id + 1), so 254 empires at most; 200 keeps headroom */
export const MAX_AI = 200
export const PLAYER_COLOR = '#5b4dff'

const hex = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0')
export function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`
}

const SYL = ['an', 'bar', 'cor', 'dal', 'el', 'fen', 'gor', 'hal', 'is', 'jor', 'kar', 'lun', 'mor', 'nor', 'or', 'pel', 'qua', 'ran', 'sel', 'tor', 'ul', 'var', 'wen', 'xan', 'yor', 'zul', 'ber', 'cas', 'dra', 'eth', 'tal', 'vor']
const END = ['ia', 'land', 'stan', 'mark', 'ora', 'ar', 'ova', 'heim', 'gard', 'esh', 'ium', 'onia']

function makeName(s: GameState, used: Set<string>): string {
  for (;;) {
    const parts = 1 + Math.floor(draw(s) * 2)
    let nm = ''
    for (let i = 0; i < parts; i++) nm += SYL[Math.floor(draw(s) * SYL.length)]
    nm = (nm + END[Math.floor(draw(s) * END.length)]).replace(/^./, (c) => c.toUpperCase())
    if (!used.has(nm)) { used.add(nm); return nm }
  }
}

export function maxAi(world: World): number {
  return Math.max(1, Math.min(MAX_AI, Math.floor(world.landCount / 3000)))
}

/** Nearest land pixel to a point, searching outward. */
export function nearestLand(world: World, x: number, y: number): number {
  x = Math.max(0, Math.min(world.w - 1, Math.round(x))); y = Math.max(0, Math.min(world.h - 1, Math.round(y)))
  for (let r = 0; r < 400; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
      const nx = x + dx, ny = y + dy
      if (inBounds(world, nx, ny) && world.land[ny * world.w + nx]) return ny * world.w + nx
    }
  }
  return -1
}

/** Claims a pixelated disc of free land around a seed (only land connected to the seed). */
function claimDisc(s: GameState, w: World, empire: number, seed: number, r: number) {
  const cx = seed % w.w, cy = (seed / w.w) | 0
  const stack = [seed]
  const seen = new Set([seed])
  while (stack.length) {
    const p = stack.pop()!
    if (s.owner[p]) continue
    setOwner(s, w, p, empire + 1)
    const x = p % w.w, y = (p / w.w) | 0
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy
      if (!inBounds(w, nx, ny) || (nx - cx) ** 2 + (ny - cy) ** 2 > r * r + r) continue
      const q = ny * w.w + nx
      if (w.land[q] && !s.owner[q] && !seen.has(q)) { seen.add(q); stack.push(q) }
    }
  }
}

/** Picks start pixels spread over the world's landmasses: big continents get more, but every region gets some. */
function pickStarts(s: GameState, w: World, taken: number[], count: number): number[] {
  const seeds = [...taken]
  const perMass = new Map<number, number>()
  for (const t of taken) perMass.set(w.mass[t], (perMass.get(w.mass[t]) ?? 0) + 1)
  const masses = w.masses.filter((m) => m.size >= 1500)
  const minDist = (p: number) => {
    let d = Infinity
    for (const q of seeds) d = Math.min(d, Math.hypot((p % w.w) - (q % w.w), ((p / w.w) | 0) - ((q / w.w) | 0)))
    return d
  }
  const spacing = Math.max(14, Math.min(45, Math.sqrt(w.landCount / (count + 1)) * 0.45))
  const out: number[] = []
  for (let i = 0; i < count; i++) {
    const weights = masses.map((m) => m.size ** 0.8 / (1 + (perMass.get(m.id) ?? 0)) ** 1.5)
    let r = draw(s) * weights.reduce((a, b) => a + b, 0)
    let mi = 0
    while (mi < masses.length - 1 && (r -= weights[mi]) > 0) mi++
    const m = masses[mi]
    const near = draw(s) < 0.3 && (perMass.get(m.id) ?? 0) > 0
    let best = -1, bd = -1
    for (let t = 0; t < 40; t++) {
      const p = m.samples[Math.floor(draw(s) * m.samples.length)]
      if (s.owner[p]) continue
      const d = minDist(p)
      if (d < spacing) continue
      const score = near ? -Math.abs(d - spacing * 2) : d
      if (best < 0 || score > bd) { best = p; bd = score }
    }
    if (best < 0) { i--; masses.splice(mi, 1); if (!masses.length) break; continue }
    seeds.push(best); out.push(best)
    perMass.set(m.id, (perMass.get(m.id) ?? 0) + 1)
    // Reserve the spot so later picks keep their distance.
    s.owner[best] = 255
  }
  for (const p of out) s.owner[p] = 0
  return out
}

function initEconomy(s: GameState, e: Empire, luck: number) {
  e.maxPop = e.pixels * B.POP_PER_PIXEL + B.CITY_POP
  e.pop = e.maxPop * B.START_POP * luck
  e.troopCap = e.pop * e.armyShare
  e.troops = e.troopCap * 0.8
  e.gold = B.START_GOLD * luck * (e.isPlayer ? 1 : 0.8 + draw(s) * 0.5) + (hasRule(s, 'rich') ? 3000 : 0)
}

const bonusRadius = (s: GameState) => (hasRule(s, 'bigStart') ? 7 : 0)

function settleCapital(s: GameState, w: World, id: number, x: number, y: number) {
  placeBuilding(s, w, id, 'city', x, y, true)
  if (hasRule(s, 'fort')) for (const [dx, dy] of N4) if (placeBuilding(s, w, id, 'post', x + dx * 6, y + dy * 6, true).ok) break
}

/** A country's research, politics and spies at the start of a match (also fills in old saves). */
export const freshNation = () => ({
  power: perType(() => 0), trait: '', techs: [], research: null, policies: [], policyAt: 0, buffs: [], mods: baseMods(),
  opinion: 0, upgrades: 0, opsWon: 0, opsAt: {}, auto: { build: false, upgrade: false, research: false, expand: false },
})

/** Places (or moves) the player's starting disc and capital. Only allowed before the match clock starts. */
export function spawnPlayer(s: GameState, w: World, x: number, y: number): boolean {
  if (s.time > 0 || !inBounds(w, x, y)) return false
  const p = y * w.w + x
  if (!w.land[p] || s.owner[p]) return false
  const e = s.empires[PLAYER_ID]
  if (e.pixels) for (let i = 0; i < s.owner.length; i++) if (s.owner[i] === PLAYER_ID + 1) setOwner(s, w, i, 0)
  s.buildings = s.buildings.filter((b) => b.owner !== PLAYER_ID)
  s.rails = s.rails.filter((r) => r.owner !== PLAYER_ID)
  reindexBuildings(s)
  claimDisc(s, w, PLAYER_ID, p, B.START_RADIUS + 1 + bonusRadius(s))
  settleCapital(s, w, PLAYER_ID, x, y)
  e.alive = true
  initEconomy(s, e, 1)
  s.config = { ...s.config, startX: x, startY: y }
  return true
}

export const needsSpawn = (s: GameState) => s.time === 0 && s.empires[PLAYER_ID].pixels === 0

export function createGame(world: World, config: MatchConfig): GameState {
  const n = world.w * world.h
  const s: GameState = {
    worldId: world.id, config, time: 0, rng: (config.seed * 2654435761) >>> 0, nextId: 1, nextSeq: 1,
    owner: new Uint8Array(n), edgePos: new Int32Array(n).fill(-1),
    empires: [], attacks: [], buildings: [], postsBy: [], bgrid: new Map(), byId: new Map(), byType: perType(() => []), rails: [], ships: [], boats: [], pacts: [], missiles: [], craters: [], offers: [], asks: [], goals: [], goalsDone: 0, landCount: world.landCount, nextHappening: firstHappening(), embargo: [], hill: null, history: [], events: [], fx: [], changed: [], fullRepaint: true,
    over: false, winner: -1,
  }
  // startX < 0: the player picks a spot on the map before the clock starts (see spawnPlayer).
  const start = config.startX >= 0 ? nearestLand(world, config.startX, config.startY) : -1
  const count = Math.max(1, Math.min(config.aiCount, MAX_AI))
  const used = new Set<string>()
  const starts = [start, ...pickStarts(s, world, start >= 0 ? [start] : [], count)]
  const prof = config.difficulty
  starts.forEach((p, i) => {
    const player = i === 0
    // Golden-angle hues, kept clear of the player's indigo; pastel so terrain reads through.
    let hue = (i * 137.508) % 360
    if (hue > 228 && hue < 278) hue = (hue + 60) % 360
    const sat = 0.4 + ((i * 7) % 5) * 0.06, lig = 0.56 + ((i * 3) % 4) * 0.04
    const e: Empire = {
      id: i, name: player ? config.playerName || 'You' : makeName(s, used),
      color: player ? config.color ?? PLAYER_COLOR : hslToHex(hue, sat, lig),
      isPlayer: player, alive: true, gold: 0, troops: 0, pop: 0, maxPop: 0, troopCap: 0, income: 0, railBoost: 0,
      pixels: 0, sx: 0, sy: 0, edge: [], incomeMul: 1, armyMul: 1, thinkAt: Infinity, hitBy: -1, hitAt: -1e9, betrayedBy: -1, launched: 0, intercepts: 0,
      counts: perType(() => 0), ...freshNation(),
      trait: player ? config.trait ?? '' : TRAITS[Math.floor(draw(s) * TRAITS.length)].id,
      armyShare: B.ARMY_SHARE, away: 0, persona: player ? 'opportunist' : PERSONAS[Math.floor(draw(s) * PERSONAS.length)],
      kills: 0, tradeGold: 0, rank: 0, peak: 0, landings: 0, pockets: 0,
    }
    if (!player) e.armyShare = PERSONA[e.persona].army
    s.empires.push(e)
    if (!player) {
      e.policies = [POLICIES[Math.floor(draw(s) * POLICIES.length)].id]
      e.incomeMul = AI[prof].incomeMul; e.armyMul = AI[prof].armyMul
      e.thinkAt = 0.5 + draw(s) * AI[prof].interval
    }
    refreshMods(s, e)
    if (p < 0) return
    const luck = player ? 1 : 0.75 + draw(s) * 0.6
    claimDisc(s, world, i, p, (player ? B.START_RADIUS + 1 : B.START_RADIUS - 2 + Math.floor(draw(s) * 4)) + bonusRadius(s))
    settleCapital(s, world, i, p % world.w, (p / world.w) | 0)
    initEconomy(s, e, luck)
  })
  reindexBuildings(s)
  initGoals(s)
  s.hill = placeHill(s, world)
  return s
}
