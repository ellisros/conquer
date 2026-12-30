import type { World } from '../world/types'
import { aiThink, minister } from './ai'
import { stepAttacks } from './attacks'
import { AI, B } from './balance'
import { reindexBuildings, stepPosts } from './buildings'
import { pushEvent, pushFx } from './events'
import { stepBoats } from './boats'
import { stepDiplomacy } from './diplomacy'
import { stepGoals } from './goals'
import { stepMissiles } from './missiles'
import { collapsePockets } from './pockets'
import { stepHappenings } from './happenings'
import { checkMode } from './modes'
import { stepNations } from './nation'
import { stepRails } from './rails'
import { draw } from './rng'
import { stepTrade } from './trade'
import type { GameState } from './types'

function economy(s: GameState, dt: number) {
  for (const e of s.empires) e.away = 0
  for (const a of s.attacks) s.empires[a.attacker].away += a.troops
  for (const b of s.boats) s.empires[b.owner].away += b.troops
  for (const e of s.empires) {
    if (!e.alive) continue
    const m = e.mods
    e.maxPop = (e.pixels * B.POP_PER_PIXEL + e.power.city * B.CITY_POP * m.city) * m.pop
    e.pop += (e.maxPop - e.pop) * B.POP_GROWTH * m.growth * dt
    // Troops are drawn from the population at a steady rate until armyShare of it is under arms.
    e.troopCap = e.pop * e.armyShare
    const armed = e.troops + e.away
    const drill = 1 + e.railBoost + Math.min(B.BARRACKS_MAX, e.power.barracks * B.BARRACKS_TRAIN)
    if (armed < e.troopCap) e.troops += Math.min(e.troopCap - armed, e.pop * B.TRAIN_RATE * e.armyMul * drill * m.train * dt)
    else if (e.troops > 0) e.troops -= Math.min(e.troops, (armed - e.troopCap) * 0.05 * dt) // demobilise
    const workers = Math.max(0, e.pop - e.troops - e.away)
    e.income = (workers * B.POP_INCOME * m.tax + e.power.factory * B.FACTORY_INCOME * m.factory - e.counts.factory * B.FACTORY_UPKEEP) * e.incomeMul + Math.min(B.INTEREST_MAX, (e.gold * m.interest) / 60)
    e.gold = Math.max(0, e.gold + e.income * dt)
  }
}

/** Buildings on conquered land change hands; buildings on nothing disappear. */
function settleBuildings(s: GameState, w: World) {
  let changed = false
  for (const b of s.buildings) {
    const o = s.owner[b.y * w.w + b.x]
    if (o && o - 1 !== b.owner) { b.owner = o - 1; b.t0 = s.time; changed = true }
  }
  if (changed) {
    s.rails = s.rails.filter((r) => s.byId.get(r.a)?.owner === r.owner && s.byId.get(r.b)?.owner === r.owner)
    s.ships = s.ships.filter((sh) => s.byId.has(sh.to) && s.byId.get(sh.from)?.owner === sh.owner)
    reindexBuildings(s)
  }
}

function checkEnd(s: GameState, w: World) {
  for (const e of s.empires) {
    if (e.alive && e.pixels === 0) {
      e.alive = false
      e.troops = 0
      s.attacks = s.attacks.filter((a) => a.attacker !== e.id)
      s.buildings = s.buildings.filter((b) => b.owner !== e.id)
      s.rails = s.rails.filter((r) => r.owner !== e.id)
      s.ships = s.ships.filter((sh) => sh.owner !== e.id)
      s.boats = s.boats.filter((b) => b.owner !== e.id)
      reindexBuildings(s)
      const front = s.attacks.find((a) => a.attacker === e.hitBy && a.target === e.id)
      pushEvent(s, 'eliminated', e.id, e.hitBy, 0, front ? Math.round(front.lx) : -1, front ? Math.round(front.ly) : -1)
      const conq = s.empires[e.hitBy]
      if (conq?.alive) {
        // The conqueror takes the treasury.
        const loot = Math.round(e.gold * B.LOOT_SHARE * conq.mods.loot)
        conq.gold += loot
        conq.kills++
        e.gold = 0
        pushEvent(s, 'loot', conq.id, e.id, loot)
      }
      if (front) pushFx(s, { k: 'fall', x: Math.round(front.lx), y: Math.round(front.ly), c: e.hitBy })
    }
  }
  const winner = checkMode(s, w)
  if (winner >= 0) {
    s.over = true
    s.winner = winner
    pushEvent(s, 'victory', winner)
  }
}

/** Advance the world by one fixed step. */
export function step(s: GameState, w: World, dt = B.STEP) {
  if (s.over) return
  s.time += dt
  const tick = Math.round(s.time * 10)
  stepNations(s, dt, tick % 10 === 2)
  economy(s, dt)
  stepAttacks(s, w, dt)
  stepPosts(s, w)
  stepMissiles(s, w)
  if (tick % 5 === 0) settleBuildings(s, w)
  stepRails(s, w, tick % 20 === 0)
  stepTrade(s, w, dt)
  stepBoats(s, w, dt)
  if (tick % 10 === 5) stepDiplomacy(s)
  if (tick % (B.POCKET_EVERY * 10) === 7) collapsePockets(s, w)
  if (tick % 10 === 3) for (const e of s.empires) if (e.isPlayer) stepGoals(s, w, e.id)
  if (tick % 10 === 8) stepHappenings(s, w)
  if (tick % 10 === 0) checkEnd(s, w)
  const p = AI[s.config.difficulty]
  if (tick % 15 === 9) for (const e of s.empires) if (e.isPlayer && e.alive) minister(s, w, e)
  for (const e of s.empires) {
    if (e.alive && !e.isPlayer && s.time >= e.thinkAt) {
      aiThink(s, w, e.id)
      e.thinkAt = s.time + p.interval * (0.8 + 0.4 * draw(s))
    }
  }
}
