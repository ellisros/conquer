import type { World } from '../world/types'
import { NAV_CELL } from '../world/types'
import { B, levelPower } from './balance'
import { oceanCellNear } from './buildings'
import { pushEvent, pushFx } from './events'
import { astar, simplify } from './path'
import { draw } from './rng'
import type { Building, GameState } from './types'

const routeCache = new WeakMap<GameState, Map<string, number[] | null>>()

function route(s: GameState, w: World, a: Building, b: Building): number[] | null {
  let cache = routeCache.get(s)
  if (!cache) routeCache.set(s, (cache = new Map()))
  const key = `${a.id}-${b.id}`
  if (cache.has(key)) return cache.get(key)!
  const c0 = oceanCellNear(w, a.x, a.y), c1 = oceanCellNear(w, b.x, b.y)
  let pts: number[] | null = null
  if (c0 >= 0 && c1 >= 0 && w.nav[c0] === w.nav[c1]) {
    const path = astar(w.navW, w.navH, c0, c1, (c) => w.nav[c] > 0, 60000)
    if (path) {
      pts = [a.x, a.y]
      for (const c of path) pts.push((c % w.navW) * NAV_CELL + NAV_CELL / 2, ((c / w.navW) | 0) * NAV_CELL + NAV_CELL / 2)
      pts.push(b.x, b.y)
      pts = simplify(pts, 2)
    }
  }
  cache.set(key, pts)
  return pts
}

const MAX_TRIP = 2200
const embargoed = (s: GameState, a: number, b: number) => s.embargo.length > 0 && ((s.empires[a].isPlayer && s.embargo.includes(b)) || (s.empires[b].isPlayer && s.embargo.includes(a)))

export function launchShip(s: GameState, w: World, from: Building): boolean {
  const ports = s.byType.port
  if (ports.length < 2) return false
  // The five nearest foreign ports, by insertion; own ports only when there are no foreign ones.
  const near: { p: Building; d: number }[] = []
  for (const p of ports) {
    if (p.owner === from.owner || embargoed(s, p.owner, from.owner)) continue
    const d = Math.hypot(p.x - from.x, p.y - from.y)
    if (d >= MAX_TRIP || (near.length === 5 && d >= near[4].d)) continue
    let i = near.length
    while (i > 0 && near[i - 1].d > d) i--
    near.splice(i, 0, { p, d })
    if (near.length > 5) near.pop()
  }
  const pool = near.length ? near.map((n) => n.p) : ports.filter((p) => p !== from && p.owner === from.owner && Math.hypot(p.x - from.x, p.y - from.y) < MAX_TRIP)
  // Try a few partners until one has a sea route.
  for (let tries = 0; tries < 3 && pool.length; tries++) {
    const to = pool.splice(Math.floor(draw(s) * pool.length), 1)[0]
    const pts = route(s, w, from, to)
    if (!pts) continue
    let len = 0
    for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1])
    s.ships.push({ id: s.nextId++, owner: from.owner, from: from.id, to: to.id, route: pts, len, dist: 0, x: pts[0], y: pts[1], angle: 0 })
    return true
  }
  return false
}

/** Puts a mover at `dist` along its route polyline. */
export function moveAlong(ship: { route: number[]; dist: number; x: number; y: number; angle: number }) {
  let d = ship.dist
  const p = ship.route
  for (let i = 2; i < p.length; i += 2) {
    const seg = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])
    if (d <= seg || i === p.length - 2) {
      const t = seg ? Math.min(1, d / seg) : 1
      ship.x = p[i - 2] + (p[i] - p[i - 2]) * t
      ship.y = p[i - 1] + (p[i + 1] - p[i - 1]) * t
      ship.angle = Math.atan2(p[i + 1] - p[i - 1], p[i] - p[i - 2])
      return
    }
    d -= seg
  }
}

export function stepTrade(s: GameState, w: World, dt: number) {
  for (const b of s.byType.port) {
    if (s.time < b.nextShip || b.off > s.time) continue
    const active = s.ships.filter((sh) => sh.from === b.id).length
    b.nextShip = s.time + B.PORT_SHIP_INTERVAL
    if (active >= 1) continue
    if (!launchShip(s, w, b)) b.nextShip = s.time + 25
  }
  for (const ship of [...s.ships]) {
    ship.dist += B.SHIP_SPEED * dt
    if (ship.dist >= ship.len) {
      s.ships.splice(s.ships.indexOf(ship), 1)
      const to = s.byId.get(ship.to)
      const foreign = !!to && to.owner !== ship.owner
      const port = s.byId.get(ship.from)
      const reward = Math.round((B.TRADE_BASE + ship.len * B.TRADE_PER_PX) * (foreign ? 1.5 : 1) * s.empires[ship.owner].mods.trade * levelPower(port?.level ?? 1))
      s.empires[ship.owner].gold += reward
      s.empires[ship.owner].tradeGold += reward
      if (foreign && s.empires[to!.owner].alive) {
        const share = Math.round(reward * B.TRADE_PARTNER_SHARE)
        s.empires[to!.owner].gold += share
        s.empires[to!.owner].tradeGold += share
      }
      pushEvent(s, 'trade', ship.owner, foreign ? to!.owner : -1, reward)
      pushFx(s, { k: 'gold', x: Math.round(ship.x), y: Math.round(ship.y), n: reward, c: ship.owner, p: foreign ? to!.owner : -1 })
    } else moveAlong(ship)
  }
}
