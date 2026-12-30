import type { World } from '../world/types'
import { startAttack } from './attacks'
import { AI, B, BUILDINGS, PERSONA, type AiProfile } from './balance'
import { OPS, POLICIES, TECH_COST } from './content'
import { hasRule, opCost, pickTech, policySlots, runOp, startResearch, togglePolicy } from './nation'
import { boatLimit, launchBoat, ownMasses } from './boats'
import { hire, hireOffer } from './army'
import { canPlace, costFor, placeBuilding, upgradeBuilding, upgradeCost } from './buildings'
import { atPeace, breakPact, offerPeace, pactWith } from './diplomacy'
import { launchMissile, readySilo, weaponCost } from './missiles'
import { draw } from './rng'
import { inBounds, inner, inside, off8 } from './territory'
import { MAX_LEVEL, type Attack, type Building, type BuildingType, type Empire, type GameState, type Weapon } from './types'

interface Contact { count: number; fx: number; fy: number }

/** Which targets (-1 = unclaimed land) does this empire border, and where? */
function contacts(s: GameState, w: World, e: Empire): Map<number, Contact> {
  const out = new Map<number, Contact>()
  const off = off8(w.w)
  const stride = Math.max(1, Math.floor(e.edge.length / 3000))
  for (let i = Math.floor(draw(s) * stride); i < e.edge.length; i += stride) {
    const p = e.edge[i]
    const safe = inner(w, p)
    for (let k = 0; k < 8; k++) {
      if (!safe && !inside(w, p, k)) continue
      const q = p + off[k]
      const t = s.owner[q] - 1
      if (t === e.id || !w.land[q]) continue
      const c = out.get(t)
      if (c) c.count += stride
      else out.set(t, { count: stride, fx: q % w.w, fy: (q / w.w) | 0 })
      break
    }
  }
  return out
}

/** A spot of our own land walking from `from` toward our centre (posts go behind the threatened border). */
function spotToward(s: GameState, w: World, e: Empire, type: BuildingType, fx: number, fy: number, back: number): [number, number] | null {
  const cx = e.sx / e.pixels, cy = e.sy / e.pixels
  const d = Math.hypot(cx - fx, cy - fy) || 1
  for (let t = back; t < d; t += 3) {
    const x = Math.round(fx + ((cx - fx) / d) * t), y = Math.round(fy + ((cy - fy) / d) * t)
    if (canPlace(s, w, e.id, type, x, y).ok) return [x, y]
  }
  return null
}

function findSpot(s: GameState, w: World, e: Empire, type: BuildingType): [number, number] | null {
  if (!e.edge.length) return null
  const cx = e.sx / e.pixels, cy = e.sy / e.pixels
  for (let tries = 0; tries < 40; tries++) {
    const p = e.edge[Math.floor(draw(s) * e.edge.length)]
    let x = p % w.w, y = (p / w.w) | 0
    if (type === 'city' || type === 'factory') {
      // Inland, spread around the country rather than piled on the capital.
      const t = 0.25 + draw(s) * 0.45
      x = Math.round(x + (cx - x) * t); y = Math.round(y + (cy - y) * t)
    }
    if (canPlace(s, w, e.id, type, x, y).ok) return [x, y]
  }
  return null
}

/** Specialist buildings: one per this many cities, how keenly, and the size a country needs first. */
const SPECIAL: [BuildingType, number, number, number][] = [
  ['farm', 2, 1, 400], ['market', 3, 0.9, 900], ['university', 4, 0.9, 1500], ['hospital', 5, 0.7, 2000], ['bank', 5, 0.7, 2500],
  ['plant', 5, 0.8, 3000], ['shipyard', 6, 0.5, 2500], ['hq', 6, 0.8, 4000], ['monument', 7, 0.5, 3000],
]

/** What this country would most like to build, best first. */
function wishes(s: GameState, e: Empire, p: AiProfile, landContact: boolean, threat: Attack | null): BuildingType[] {
  const c = e.counts
  const want: [BuildingType, number][] = [
    ['city', e.pop > e.maxPop * 0.75 ? 3 : 0.8],
    ['factory', c.factory <= c.city / 2 ? 1.8 : 0.5],
    ['port', !landContact && c.port === 0 ? 6 : c.port < 1 + e.pixels / 15000 ? 1.2 : 0.2],
    ['post', threat && threat.troops > e.troops * 0.3 ? 4 : 0],
    ['fortress', threat && threat.troops > e.troops * 0.5 && c.fortress < 1 + c.post / 3 ? 3 : 0],
    ['barracks', c.barracks < 1 + c.city / 3 ? 1.1 : 0.2],
  ]
  if (draw(s) < p.learn) for (const [t, per, desire, size] of SPECIAL) if (e.pixels > size && c[t] < Math.min(BUILDINGS[t].cap ?? 9, 1 + c.city / per)) want.push([t, desire])
  if (!hasRule(s, 'noMissiles')) want.push(
    // Air defence once missiles exist in the world; urgently after being hit.
    ['sam', !armsRace(s, e.id) || e.pixels < 4000 || c.sam >= 1 + e.pixels / 30000 ? 0 : s.time - e.hitAt < 30 && s.missiles.length ? 4 : c.sam ? 0.5 : 1.2],
    ['radar', c.sam >= 2 && c.radar < 2 ? 0.6 : 0],
    // Silos are for powers: big countries, past the opening.
    ['silo', s.time > 240 && e.pixels > 12000 && c.silo < 1 + Math.floor(e.pixels / 60000) ? p.nukes : 0],
    ['arsenal', c.silo > 0 && c.arsenal < 2 ? 0.5 : 0],
  )
  const taste = PERSONA[e.persona].build
  return want
    .map(([t, d]) => ({ t, d: d * (taste[t] ?? 1) }))
    .filter((x) => x.d > 0.3)
    .map((x) => ({ ...x, d: x.d * (1 + draw(s) * p.blunder * 2) }))
    .sort((x, y) => y.d - x.d)
    .map((x) => x.t)
}

function spend(s: GameState, w: World, e: Empire, p: AiProfile, landContact: boolean, threat: Attack | null) {
  for (let n = 0; n < 3; n++) {
    let bought = false
    for (const type of wishes(s, e, p, landContact, threat)) {
      if (e.gold < costFor(s, e.id, type)) continue
      const spot = (type === 'post' || type === 'fortress') && threat ? spotToward(s, w, e, type, threat.lx, threat.ly, 12) : findSpot(s, w, e, type)
      if (spot && placeBuilding(s, w, e.id, type, spot[0], spot[1]).ok) { bought = true; break }
    }
    if (!bought) break
  }
}

/** Improve the building that gives most for its price, if the treasury can take it. */
function improve(s: GameState, e: Empire, keep: number) {
  let best: Building | null = null, bs = Infinity
  // A sample is plenty: big countries own hundreds of buildings.
  const n = s.buildings.length
  for (let i = 0, k = Math.floor(draw(s) * n); i < Math.min(n, 400); i++) {
    const b = s.buildings[(k + i) % n]
    if (b.owner !== e.id || b.level >= MAX_LEVEL) continue
    const score = upgradeCost(s, b) / (b.type === 'city' ? 3 : b.type === 'factory' ? 2 : 1)
    if (score < bs) { bs = score; best = b }
  }
  if (best && e.gold > upgradeCost(s, best) * keep) upgradeBuilding(s, e.id, best.id)
}

function study(s: GameState, e: Empire, favourite: string, keep: number) {
  if (e.research || hasRule(s, 'noTech')) return
  const t = pickTech(s, e, favourite)
  if (t && e.gold > TECH_COST[t.tier] * keep) startResearch(s, e.id, t.id)
}

/** The player's ministers: the same routines the AI uses, one per switch. */
export function minister(s: GameState, w: World, e: Empire) {
  const a = e.auto
  if (!e.pixels || !(a.build || a.upgrade || a.research || a.expand)) return
  const found = contacts(s, w, e)
  const threat = s.attacks.filter((x) => x.target === e.id && x.lx >= 0).sort((x, y) => y.troops - x.troops)[0] ?? null
  if (a.research) study(s, e, 'Economy', 1.1)
  if (a.build) spend(s, w, e, { ...AI.normal, learn: 1, blunder: 0, nukes: 0 }, found.size > 0, threat)
  if (a.upgrade) improve(s, e, 1.5)
  // Settle free land with whatever can be spared, unless troops are already on it.
  const free = found.get(-1)
  if (a.expand && free && !threat && e.troops > 60 && !s.attacks.some((x) => x.attacker === e.id && x.target < 0)) startAttack(s, w, e.id, -1, e.troops * 0.35)
}

/** Now and then a rival's agents try something on a neighbour. */
function spying(s: GameState, w: World, e: Empire, p: AiProfile, found: Map<number, Contact>) {
  if (s.time < p.peace || hasRule(s, 'noSpies') || draw(s) > 0.02 * p.aggression) return
  const marks = [...found.keys()].filter((t) => t >= 0 && !atPeace(s, e.id, t))
  if (!marks.length) return
  const t = marks[Math.floor(draw(s) * marks.length)]
  const o = OPS[Math.floor(draw(s) * OPS.length)]
  if (e.gold > opCost(s, o.id, t) * 2) runOp(s, w, e.id, t, o.id)
}

/** Does any other living empire own a silo? */
const armsRace = (s: GameState, id: number) => s.byType.silo.some((b) => b.owner !== id)

/** A pixel of empire t's land near (x, y), searched outward in rings. */
function landOf(s: GameState, w: World, t: number, x: number, y: number, R = 14): [number, number] | null {
  for (let r = 0; r <= R; r += 2) for (let k = 0; k < Math.max(1, r * 4); k++) {
    const a = (k / Math.max(1, r * 4)) * Math.PI * 2
    const px = Math.round(x + Math.cos(a) * r), py = Math.round(y + Math.sin(a) * r)
    if (inBounds(w, px, py) && s.owner[py * w.w + px] === t + 1) return [px, py]
  }
  return null
}

/**
 * Silo doctrine: blunt the biggest army attacking us with a strike on its front, otherwise bomb
 * a rival's city or silo. The player is spared during the opening peace.
 */
function missiles(s: GameState, w: World, e: Empire, p: AiProfile, found: Map<number, Contact>, threat: Attack | null) {
  if (!e.counts.silo || p.nukes <= 0 || draw(s) > 0.06 * p.nukes || !readySilo(s, e.id, 0, 0)) return
  const spared = (t: number) => t < 0 || atPeace(s, e.id, t) || (s.empires[t].isPlayer && s.time < p.peace * 1.5)
  const cost = (wp: Weapon) => weaponCost(s, e.id, wp)
  const nukes = !hasRule(s, 'noNukes')
  const pick = (): Weapon => {
    if (nukes && e.gold > cost('mirv') * 2) return 'mirv'
    if (nukes && e.gold > cost('hydrogen') * 1.6) return 'hydrogen'
    const list = (['atom', 'fire', 'cluster', 'emp', 'buster', 'neutron'] as const).filter((wp) => e.gold > cost(wp) * 1.5 && (nukes || wp === 'cluster' || wp === 'emp' || wp === 'buster'))
    return list.length ? list[Math.floor(draw(s) * list.length)] : 'strike'
  }
  if (threat && !spared(threat.attacker) && threat.troops > e.troops * 0.4 && e.gold > cost('strike') * 1.3) {
    const at = landOf(s, w, threat.attacker, threat.lx, threat.ly)
    if (at && launchMissile(s, w, e.id, nukes && e.gold > cost('atom') * 2 ? 'atom' : 'strike', at[0], at[1]).ok) return
  }
  const weapon = pick()
  if (weapon === 'strike' || draw(s) > e.gold / (cost(weapon) * 4)) return
  // Rivals we touch, plus the runaway leader.
  const rivals = new Set([...found.keys()].filter((t) => !spared(t)))
  const lead = leaderOf(s)
  if (lead.id !== e.id && !spared(lead.id) && lead.pixels > e.pixels) rivals.add(lead.id)
  const marks = s.buildings.filter((b) => rivals.has(b.owner) && (b.type === 'city' || b.type === 'silo' || b.type === 'factory'))
  if (!marks.length) return
  const b = marks[Math.floor(draw(s) * marks.length)]
  launchMissile(s, w, e.id, weapon, b.x, b.y)
}

function leaderOf(s: GameState): Empire {
  return s.empires.reduce((a, e) => (e.alive && e.pixels > a.pixels ? e : a), s.empires[0])
}

/** A landing spot across the water worth invading: free land first, then weak neighbours. */
function overseas(s: GameState, w: World, e: Empire, peace: number): [number, number] | null {
  const mine = ownMasses(s, w, e.id)
  const cx = e.sx / e.pixels, cy = e.sy / e.pixels
  const masses = w.masses.filter((m) => m.size >= 150 && !mine.has(m.id))
  if (!masses.length) return null
  let best: [number, number] | null = null, bs = 0
  for (let t = 0; t < 50; t++) {
    const m = masses[Math.floor(draw(s) * masses.length)]
    const q = m.samples[Math.floor(draw(s) * m.samples.length)]
    const x = q % w.w, y = (q / w.w) | 0
    const d = Math.hypot(x - cx, y - cy)
    if (d > 650) continue
    const o = s.owner[q] - 1
    if (atPeace(s, e.id, o)) continue
    const worth = o < 0 ? 2.5 : e.troops / Math.max(10, s.empires[o].troops)
    if (o >= 0 && (worth < 1.5 || (s.empires[o].isPlayer && s.time < peace))) continue
    const score = worth / (1 + d / 150)
    if (score > bs) { bs = score; best = [x, y] }
  }
  return best
}

function attack(s: GameState, w: World, e: Empire, p: AiProfile, found: Map<number, Contact>, threat: Attack | null) {
  const temper = PERSONA[e.persona]
  const mine = s.attacks.filter((a) => a.attacker === e.id)
  const ready = e.troops / Math.max(1, e.troopCap)
  if (draw(s) < p.idle || ready < p.trigger) return

  // Hit back at whoever is attacking us if we can win; otherwise keep troops home to absorb it.
  if (threat && s.time >= B.AI_GRACE) {
    const foe = s.empires[threat.attacker]
    const c = found.get(threat.attacker)
    if (c && e.troops > foe.troops * 1.1) {
      startAttack(s, w, e.id, foe.id, e.troops * p.commit, foe.sx / foe.pixels, foe.sy / foe.pixels)
      return
    }
    if (threat.troops > e.troops * 0.5) return
  }

  const leader = leaderOf(s)
  const free = [...found.keys()].some((t) => t < 0)
  const siege = s.config.mode === 'survival'
  let best = -2, bestScore = 0
  let betray = -1
  for (const [t, c] of found) {
    const ongoing = mine.find((a) => a.target === t)
    let score: number
    if (t < 0) {
      // Land grab first: unclaimed land is cheap population.
      score = 3 * Math.sqrt(c.count) * (ongoing && ongoing.troops > e.troops * 0.3 ? 0.3 : 1)
    } else {
      if (s.time < B.AI_GRACE) continue
      const d = s.empires[t]
      if (!d.alive || (d.isPlayer && s.time < p.peace)) continue
      // Don't let the whole neighbourhood dogpile the player at once.
      if (d.isPlayer && !mine.some((a) => a.target === t) && new Set(s.attacks.filter((a) => a.target === t && a.attacker !== e.id).map((a) => a.attacker)).size >= (siege ? 8 : p.pile)) continue
      const ratio = e.troops / Math.max(10, d.troops)
      // Treaties hold, except that a much stronger warlord or opportunist may tear one up.
      const treaty = atPeace(s, e.id, t)
      if (treaty && !(ratio > 3 && (e.persona === 'warlord' || e.persona === 'opportunist') && draw(s) < 0.04)) continue
      // Troops sitting at the cap stop regenerating: a full army attacks even an even match.
      if (ratio < p.minRatio && !(ready > 0.92 && ratio > 0.7)) continue
      const cost = B.ENEMY_COST + (d.troops / Math.max(1, d.pixels)) * B.DENSITY_COST
      const gain = (e.troops * p.commit) / cost
      score = Math.sqrt(c.count) * Math.min(4, ratio) * p.aggression * temper.aggro * Math.min(3, gain / Math.max(50, e.pixels * 0.05))
      if (e.persona === 'turtle' && t !== e.hitBy) score *= 0.3
      if (e.persona === 'opportunist' && ratio > 2.5) score *= 1.8
      if (free) score *= 0.35 // rather grab free land than fight
      if (d.isPlayer) score *= p.hunt
      if (t === e.hitBy && s.time - e.hitAt < 120) score *= 1.6
      if (d.pixels < e.pixels * 0.3) score *= 1.5 // finish off the weak
      if (d === leader && d.pixels / w.landCount > 0.12) score *= p.gang
      if (ongoing) score *= 0.6
      if (siege && d.isPlayer) score *= 4
    }
    score *= 1 + (draw(s) - 0.5) * 2 * p.blunder
    if (score > bestScore) { bestScore = score; best = t; betray = t >= 0 && atPeace(s, e.id, t) ? t : -1 }
  }
  const send = e.troops * p.commit
  const sailing = s.boats.filter((b) => b.owner === e.id).length
  // Islands, or crowded coasts with no free land: look across the water.
  if ((best === -2 || (!free && draw(s) < 0.15 * temper.aggro)) && sailing < boatLimit(s, e.id) && e.troops > B.BOAT_MIN * 3) {
    const spot = overseas(s, w, e, p.peace)
    if (spot && launchBoat(s, w, e.id, spot[0], spot[1], send * 0.7).ok) return
  }
  if (best === -2) return
  if (best < 0) { startAttack(s, w, e.id, -1, send * 0.75); return }
  if (mine.length >= p.maxAttacks && !mine.some((a) => a.target === best)) return
  const d = s.empires[best]
  if (betray === best) breakPact(s, e.id, best)
  startAttack(s, w, e.id, best, send, d.sx / d.pixels, d.sy / d.pixels)
}

/**
 * AIs ask the player for peace when it suits them: losing a war against the player, or busy with
 * someone else while the player sits on their border with a real army.
 */
function diplomacy(s: GameState, e: Empire, p: AiProfile, found: Map<number, Contact>, threat: Attack | null) {
  const pl = s.empires.find((x) => x.isPlayer)
  if (!pl?.alive || s.time < p.peace || atPeace(s, e.id, pl.id) || e.persona === 'warlord') return
  const vsPlayer = s.attacks.find((x) => x.attacker === pl.id && x.target === e.id)
  const losing = vsPlayer && vsPlayer.troops > e.troops * 1.3
  const distracted = threat && threat.attacker !== pl.id && found.has(pl.id) && pl.troops > e.troops * 0.6
  if ((losing && draw(s) < 0.12) || (distracted && draw(s) < 0.05)) offerPeace(s, e.id, pl.id)
}

/** Allies of the player march against whoever attacks the player, if they share a border and can spare the troops. */
function aidAlly(s: GameState, w: World, e: Empire, p: AiProfile, found: Map<number, Contact>): boolean {
  const pl = s.empires.find((x) => x.isPlayer)
  if (!pl?.alive || !pactWith(s, e.id, pl.id)?.ally || e.troops < e.troopCap * p.trigger) return false
  const foe = s.attacks.find((a) => a.target === pl.id && found.has(a.attacker) && !atPeace(s, e.id, a.attacker))?.attacker
  if (foe === undefined || draw(s) > 0.5) return false
  const f = s.empires[foe]
  return startAttack(s, w, e.id, foe, e.troops * p.commit, f.sx / f.pixels, f.sy / f.pixels).ok
}

export function aiThink(s: GameState, w: World, id: number) {
  const e = s.empires[id]
  const p = AI[s.config.difficulty]
  if (!e.pixels) return
  const taste = PERSONA[e.persona]
  const found = contacts(s, w, e)
  const threat = s.attacks.filter((a) => a.target === id && a.lx >= 0).sort((a, b) => b.troops - a.troops)[0] ?? null
  // Arm up while under attack, stand down to the temperament's level in peace.
  e.armyShare = Math.min(0.7, PERSONA[e.persona].army + (threat ? 0.15 : 0))
  const keen = draw(s) < p.learn
  if (keen) study(s, e, taste.study, threat ? 3 : 1.6)
  spend(s, w, e, p, found.size > 0, threat)
  if (keen) improve(s, e, 2.5)
  if (keen && e.policies.length < policySlots(e)) togglePolicy(s, id, POLICIES[Math.floor(draw(s) * POLICIES.length)].id)
  spying(s, w, e, p, found)
  if (aidAlly(s, w, e, p, found)) return
  // Rich and threatened (or rich and idle): buy an army with the leftover treasury.
  const offer = hireOffer(e)
  if (offer.troops > 0 && e.gold > offer.cost * (threat ? 1.2 : 4)) hire(s, id)
  diplomacy(s, e, p, found, threat)
  missiles(s, w, e, p, found, threat)
  attack(s, w, e, p, found, threat)
}
