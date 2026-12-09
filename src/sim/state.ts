import type { World } from '../world/types'
import { AI, B } from './balance'
import { placeBuilding, reindexBuildings } from './buildings'
import { draw } from './rng'
import { N8, inBounds, setOwner } from './territory'
import type { Empire, GameState, MatchConfig } from './types'

export const PLAYER_ID = 0
export const PLAYER_COLOR = '#28e0c4'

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
  return Math.max(1, Math.min(40, Math.floor(world.landCount / 12000)))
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

/** Eden-style blob growth over free land. */
function growBlob(s: GameState, w: World, empire: number, seed: number, size: number) {
  const frontier = [seed]
  const seen = new Set([seed])
  let n = 0
  while (frontier.length && n < size) {
    const k = Math.floor(draw(s) * frontier.length)
    const p = frontier[k]
    frontier[k] = frontier[frontier.length - 1]; frontier.pop()
    if (s.owner[p]) continue
    setOwner(s, w, p, empire + 1)
    n++
    const x = p % w.w, y = (p / w.w) | 0
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy
      if (!inBounds(w, nx, ny)) continue
      const q = ny * w.w + nx
      if (w.land[q] && !s.owner[q] && !seen.has(q)) { seen.add(q); frontier.push(q) }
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
      if (d < 45) continue
      const score = near ? -Math.abs(d - 110) : d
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

export function createGame(world: World, config: MatchConfig): GameState {
  const n = world.w * world.h
  const s: GameState = {
    worldId: world.id, config, time: 0, rng: (config.seed * 2654435761) >>> 0, nextId: 1, nextSeq: 1,
    owner: new Uint8Array(n), edgePos: new Int32Array(n).fill(-1),
    empires: [], attacks: [], buildings: [], postsBy: [], rails: [], ships: [], events: [], fx: [], changed: [], fullRepaint: true,
    over: false, winner: -1,
  }
  const start = nearestLand(world, config.startX, config.startY)
  const count = Math.max(1, Math.min(config.aiCount, 60))
  const used = new Set<string>()
  const starts = [start, ...pickStarts(s, world, [start], count)]
  const prof = config.difficulty
  starts.forEach((p, i) => {
    const player = i === 0
    const hue = (200 + ((i * 137.508) % 360) * (230 / 360)) % 360
    const e: Empire = {
      id: i, name: player ? config.playerName || makeName(s, used) : makeName(s, used),
      color: player ? PLAYER_COLOR : hslToHex(hue, 0.68, 0.56),
      isPlayer: player, alive: true, gold: 0, troops: 0, pop: 0, maxPop: 0, troopCap: 0, income: 0, railBoost: 0,
      pixels: 0, sx: 0, sy: 0, edge: [], incomeMul: 1, armyMul: 1, thinkAt: Infinity, hitBy: -1, hitAt: -1e9,
      counts: { city: 0, factory: 0, port: 0, post: 0 },
    }
    s.empires.push(e)
    const size = player ? 900 : Math.round(450 + draw(s) * 900)
    const luck = player ? 1 : 0.75 + draw(s) * 0.6
    growBlob(s, world, i, p, size)
    placeBuilding(s, world, i, 'city', p % world.w, (p / world.w) | 0, true)
    if (!player) {
      e.incomeMul = AI[prof].incomeMul; e.armyMul = AI[prof].armyMul
      e.thinkAt = 1 + draw(s) * AI[prof].interval
    }
    e.maxPop = e.pixels * B.POP_PER_PIXEL + B.CITY_POP
    e.pop = e.maxPop * B.START_POP * luck
    e.troopCap = e.pop * B.TROOP_SHARE * e.armyMul
    e.troops = Math.max(120, e.troopCap * 0.6 * luck)
    e.gold = B.START_GOLD * luck * (player ? 1 : 0.8 + draw(s) * 0.5)
  })
  reindexBuildings(s)
  return s
}
