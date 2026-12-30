import type { World } from '../world/types'
import { NAV_CELL } from '../world/types'
import type { ActionResult } from './attacks'
import { B, BUILDINGS, buildingCost, levelPower } from './balance'
import { pushEvent, pushFx } from './events'
import { connectRails } from './rails'
import { draw } from './rng'
import { N8, inBounds, isCoastal, setOwner } from './territory'
import { BUILDING_TYPES, MAX_LEVEL, RAILED, perType, type Building, type BuildingType, type GameState } from './types'

const G = 16
const gkey = (x: number, y: number) => ((y / G) | 0) * 4096 + ((x / G) | 0)

/** Buildings within r (≤ G) of a point, via the grid index. */
function near(s: GameState, x: number, y: number, r: number): Building[] {
  const out: Building[] = []
  const y1 = Math.floor((y + r) / G), x1 = Math.floor((x + r) / G)
  for (let gy = Math.floor((y - r) / G); gy <= y1; gy++) for (let gx = Math.floor((x - r) / G); gx <= x1; gx++) {
    const cell = s.bgrid.get(gy * 4096 + gx)
    if (cell) for (const b of cell) if ((b.x - x) ** 2 + (b.y - y) ** 2 <= r * r) out.push(b)
  }
  return out
}

export function reindexBuildings(s: GameState) {
  s.bgrid = new Map()
  s.byId = new Map()
  s.byType = perType(() => [])
  s.postsBy = s.empires.map(() => [])
  for (const e of s.empires) for (const t of BUILDING_TYPES) e.counts[t] = 0
  for (const b of s.buildings) addToIndex(s, b)
  addPower(s)
}

/** Totals each country's working buildings by level. Cheap enough for once a second, which is how EMPs wear off. */
export function addPower(s: GameState) {
  for (const e of s.empires) for (const t of BUILDING_TYPES) e.power[t] = 0
  for (const b of s.buildings) if (b.off <= s.time) s.empires[b.owner].power[b.type] += levelPower(b.level)
}

/** Every index lists buildings in `s.buildings` order, so adding one is just an append. */
function addToIndex(s: GameState, b: Building) {
  const k = gkey(b.x, b.y)
  const cell = s.bgrid.get(k)
  if (cell) cell.push(b); else s.bgrid.set(k, [b])
  s.byId.set(b.id, b)
  s.byType[b.type].push(b)
  s.empires[b.owner].counts[b.type]++
  if (b.type === 'post' || b.type === 'fortress') s.postsBy[b.owner].push(b)
}

export const costFor = (s: GameState, empire: number, type: BuildingType) => Math.round(buildingCost(type, s.empires[empire].counts[type]) * s.empires[empire].mods.build)

export const upgradeCost = (s: GameState, b: Building) =>
  Math.round(BUILDINGS[b.type].base * B.UPGRADE_COST * B.UPGRADE_GROWTH ** (b.level - 1) * (1 + s.empires[b.owner].counts[b.type] * B.UPGRADE_CROWD) * s.empires[b.owner].mods.build)

export function upgradeBuilding(s: GameState, empire: number, id: number): ActionResult {
  const b = s.byId.get(id), e = s.empires[empire]
  if (s.over || !b || b.owner !== empire) return { ok: false, reason: 'Not your building' }
  if (b.level >= MAX_LEVEL) return { ok: false, reason: 'Already at the highest level' }
  const cost = upgradeCost(s, b)
  if (e.gold < cost) return { ok: false, reason: `Upgrading costs ${cost} gold` }
  e.gold -= cost
  if (b.off <= s.time) e.power[b.type] += levelPower(b.level + 1) - levelPower(b.level)
  b.level++
  e.upgrades++
  pushFx(s, { k: 'level', x: b.x, y: b.y, c: empire })
  pushEvent(s, 'upgrade', empire, -1, BUILDING_TYPES.indexOf(b.type), b.x, b.y)
  return { ok: true }
}

/** Guard radius of posts and fortresses, cover of air defence; 0 for everything else. */
export function rangeOf(s: GameState, owner: number, type: BuildingType, level = 1): number {
  const base = type === 'post' ? B.POST_RADIUS : type === 'sam' ? B.SAM_RADIUS : type === 'fortress' ? B.FORTRESS_RADIUS : 0
  return base * (1 + (level - 1) * 0.08) * s.empires[owner].mods.reach
}

const oceanMemo = new WeakMap<World, Int32Array>()
const RADIUS = 3

/** Open-ocean cell near a coastal pixel, or -1 (ports need real sea access). Remembered per grid cell. */
export function oceanCellNear(w: World, x: number, y: number): number {
  let memo = oceanMemo.get(w)
  if (!memo) oceanMemo.set(w, (memo = new Int32Array(w.navW * w.navH).fill(-2)))
  const c = ((y / NAV_CELL) | 0) * w.navW + ((x / NAV_CELL) | 0)
  if (memo[c] === -2) memo[c] = findOcean(w, x, y)
  return memo[c]
}

function findOcean(w: World, x: number, y: number): number {
  const cx = (x / NAV_CELL) | 0, cy = (y / NAV_CELL) | 0
  let best = -1, bd = Infinity
  for (let dy = -RADIUS; dy <= RADIUS; dy++) for (let dx = -RADIUS; dx <= RADIUS; dx++) {
    const nx = cx + dx, ny = cy + dy
    if (nx < 0 || ny < 0 || nx >= w.navW || ny >= w.navH) continue
    const c = ny * w.navW + nx
    if (w.nav[c] && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = c }
  }
  return best
}

export function canPlace(s: GameState, w: World, empire: number, type: BuildingType, x: number, y: number): ActionResult {
  if (!inBounds(w, x, y) || !w.land[y * w.w + x]) return { ok: false, reason: 'Must be placed on land' }
  if (s.owner[y * w.w + x] !== empire + 1) return { ok: false, reason: 'Must be placed on your territory' }
  if (near(s, x, y, B.MIN_SPACING - 0.01).length) return { ok: false, reason: 'Too close to another building' }
  if ((type === 'port' || type === 'shipyard') && (!isCoastal(w, x, y) || oceanCellNear(w, x, y) < 0)) return { ok: false, reason: `${BUILDINGS[type].name}s need an ocean coast` }
  return { ok: true }
}

export function placeBuilding(s: GameState, w: World, empire: number, type: BuildingType, x: number, y: number, free = false): ActionResult {
  const e = s.empires[empire]
  if (s.over) return { ok: false, reason: 'Match is over' }
  const ok = canPlace(s, w, empire, type, x, y)
  if (!ok.ok) return ok
  const cost = costFor(s, empire, type)
  if (!free) {
    if (e.gold < cost) return { ok: false, reason: 'Not enough gold' }
    e.gold -= cost
  }
  const b: Building = { id: s.nextId++, type, owner: empire, x, y, t0: s.time, level: 1, off: 0, nextShot: type === 'post' ? s.time + 1 : s.time, threatT: -1e9, threatX: x, threatY: y, nextShip: s.time + 4 + draw(s) * B.PORT_SHIP_INTERVAL }
  s.buildings.push(b)
  addToIndex(s, b)
  e.power[type] += 1
  if (RAILED.has(type)) connectRails(s, w, b)
  pushEvent(s, 'built', empire, -1, BUILDING_TYPES.indexOf(type))
  return { ok: true }
}

export function demolish(s: GameState, empire: number, id: number): ActionResult {
  const k = s.buildings.findIndex((b) => b.id === id)
  if (k < 0 || s.buildings[k].owner !== empire) return { ok: false, reason: 'Not your building' }
  const b = s.buildings[k]
  const e = s.empires[empire]
  e.gold += Math.round(buildingCost(b.type, Math.max(0, e.counts[b.type] - 1)) * B.DEMOLISH_REFUND)
  removeBuilding(s, id)
  return { ok: true }
}

export function removeBuilding(s: GameState, id: number) {
  s.buildings = s.buildings.filter((b) => b.id !== id)
  s.rails = s.rails.filter((r) => r.a !== id && r.b !== id)
  s.ships = s.ships.filter((sh) => sh.from !== id && sh.to !== id)
  reindexBuildings(s)
}

export function buildingAt(s: GameState, x: number, y: number, slack = 3): Building | null {
  let best: Building | null = null, bd = slack * slack
  for (const b of near(s, x, y, Math.min(G, slack))) {
    const d = (b.x - x) ** 2 + (b.y - y) ** 2
    if (d <= bd) { bd = d; best = b }
  }
  return best
}

/** Defence posts fire on enemy pixels that border their owner's land inside their radius. */
export function stepPosts(s: GameState, w: World) {
  for (const post of s.byType.post) {
    if (post.off > s.time || s.time < post.nextShot || s.time - post.threatT > 4) continue
    post.nextShot = s.time + B.POST_INTERVAL
    const me = s.empires[post.owner]
    if (me.troops < B.POST_SHOT_COST) continue
    const R = rangeOf(s, post.owner, 'post', post.level)
    // Gather enemy pixels near the threat that touch our land.
    const cand: number[] = []
    const r = 7
    for (let y = post.threatY - r; y <= post.threatY + r; y++) for (let x = post.threatX - r; x <= post.threatX + r; x++) {
      if (!inBounds(w, x, y) || (x - post.x) ** 2 + (y - post.y) ** 2 > R * R) continue
      const p = y * w.w + x
      const o = s.owner[p]
      if (!o || o === post.owner + 1 || !w.land[p]) continue
      for (const [dx, dy] of N8) {
        const nx = x + dx, ny = y + dy
        if (inBounds(w, nx, ny) && s.owner[ny * w.w + nx] === post.owner + 1) { cand.push(p); break }
      }
    }
    if (!cand.length) continue
    // Neighbouring posts that can also reach the threat add firepower.
    const helpers = s.postsBy[post.owner].filter((q) => q !== post && q.type === 'post' && (q.x - post.threatX) ** 2 + (q.y - post.threatY) ** 2 <= (R * 1.6) ** 2).length
    const shots = Math.min(cand.length, Math.round((B.POST_SHOTS + (post.level - 1) * 2) * me.mods.post) + helpers * 2)
    for (let i = 0; i < shots; i++) {
      const k = Math.floor(draw(s) * cand.length)
      const p = cand.splice(k, 1)[0]
      const x = p % w.w, y = (p / w.w) | 0
      const victim = s.owner[p] - 1
      if (s.owner[p] === 0 || victim === post.owner) continue
      me.troops -= B.POST_SHOT_COST
      setOwner(s, w, p, post.owner + 1)
      pushFx(s, { k: 'shot', x0: post.x, y0: post.y, x1: x, y1: y, c: post.owner })
    }
  }
}

export { BUILDINGS }
