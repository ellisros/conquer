import type { World } from '../world/types'
import { startAttack } from './attacks'
import { AI, B, PERSONA, WEAPON_INFO, type AiProfile } from './balance'
import { boatLimit, launchBoat, ownMasses } from './boats'
import { hire, hireOffer } from './army'
import { canPlace, costFor, placeBuilding } from './buildings'
import { atPeace, breakPact, offerPeace } from './diplomacy'
import { launchMissile, readySilo } from './missiles'
import { draw } from './rng'
import { N8, inBounds } from './territory'
import type { Attack, BuildingType, Empire, GameState } from './types'

interface Contact { count: number; fx: number; fy: number }

/** Which targets (-1 = unclaimed land) does this empire border, and where? */
function contacts(s: GameState, w: World, e: Empire): Map<number, Contact> {
  const out = new Map<number, Contact>()
  const stride = Math.max(1, Math.floor(e.edge.length / 3000))
  for (let i = Math.floor(draw(s) * stride); i < e.edge.length; i += stride) {
    const p = e.edge[i]
    const x = p % w.w, y = (p / w.w) | 0
    for (const [dx, dy] of N8) {
      const nx = x + dx, ny = y + dy
      if (!inBounds(w, nx, ny)) continue
      const q = ny * w.w + nx
      if (!w.land[q]) continue
      const t = s.owner[q] - 1
      if (t === e.id) continue
      const c = out.get(t) ?? { count: 0, fx: nx, fy: ny }
      c.count += stride
      out.set(t, c)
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

function spend(s: GameState, w: World, e: Empire, p: AiProfile, landContact: boolean, threat: Attack | null) {
  const taste = PERSONA[e.persona].build
  for (let n = 0; n < 3; n++) {
    const want: [BuildingType, number][] = [
      ['city', e.pop > e.maxPop * 0.75 ? 3 : 0.8],
      ['factory', e.counts.factory <= e.counts.city / 2 ? 1.8 : 0.5],
      ['port', !landContact && e.counts.port === 0 ? 6 : e.counts.port < 1 + e.pixels / 15000 ? 1.2 : 0.2],
      ['post', threat && threat.troops > e.troops * 0.3 ? 4 : 0],
      ['barracks', e.counts.barracks < 1 + e.counts.city / 3 ? 1.1 : 0.2],
      // Air defence once missiles exist in the world; urgently after being hit.
      ['sam', !armsRace(s, e.id) || e.pixels < 4000 || e.counts.sam >= 1 + e.pixels / 30000 ? 0 : s.time - e.hitAt < 30 && s.missiles.length ? 4 : e.counts.sam ? 0.5 : 1.2],
      // Silos are for powers: big countries, past the opening.
      ['silo', s.time > 240 && e.pixels > 12000 && e.counts.silo < 1 + Math.floor(e.pixels / 60000) ? p.nukes : 0],
    ]
    for (const wt of want) wt[1] *= taste[wt[0]]
    want.sort((a, b) => b[1] * (1 + draw(s) * p.blunder * 2) - a[1] * (1 + draw(s) * p.blunder * 2))
    let bought = false
    for (const [type, desire] of want) {
      if (desire <= 0.3 || e.gold < costFor(s, e.id, type)) continue
      const spot = type === 'post' && threat ? spotToward(s, w, e, type, threat.lx, threat.ly, 12) : findSpot(s, w, e, type)
      if (spot && placeBuilding(s, w, e.id, type, spot[0], spot[1]).ok) { bought = true; break }
    }
    if (!bought) break
  }
}

/** Does any other living empire own a silo? */
const armsRace = (s: GameState, id: number) => s.buildings.some((b) => b.type === 'silo' && b.owner !== id)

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
  const pick = () => (e.gold > WEAPON_INFO.hydrogen.cost * 1.6 ? 'hydrogen' : e.gold > WEAPON_INFO.atom.cost * 1.5 ? 'atom' : 'strike') as 'strike' | 'atom' | 'hydrogen'
  if (threat && !spared(threat.attacker) && threat.troops > e.troops * 0.4 && e.gold > WEAPON_INFO.strike.cost * 1.3) {
    const at = landOf(s, w, threat.attacker, threat.lx, threat.ly)
    if (at && launchMissile(s, w, e.id, e.gold > WEAPON_INFO.atom.cost * 2 ? 'atom' : 'strike', at[0], at[1]).ok) return
  }
  const weapon = pick()
  if (weapon === 'strike' || draw(s) > e.gold / (WEAPON_INFO[weapon].cost * 4)) return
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
      if (d.isPlayer && !mine.some((a) => a.target === t) && new Set(s.attacks.filter((a) => a.target === t && a.attacker !== e.id).map((a) => a.attacker)).size >= p.pile) continue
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

export function aiThink(s: GameState, w: World, id: number) {
  const e = s.empires[id]
  const p = AI[s.config.difficulty]
  if (!e.pixels) return
  const found = contacts(s, w, e)
  const threat = s.attacks.filter((a) => a.target === id && a.lx >= 0).sort((a, b) => b.troops - a.troops)[0] ?? null
  // Arm up while under attack, stand down to the temperament's level in peace.
  e.armyShare = Math.min(0.7, PERSONA[e.persona].army + (threat ? 0.15 : 0))
  spend(s, w, e, p, found.size > 0, threat)
  // Rich and threatened (or rich and idle): buy an army with the leftover treasury.
  const offer = hireOffer(e)
  if (offer.troops > 0 && e.gold > offer.cost * (threat ? 1.2 : 4)) hire(s, id)
  diplomacy(s, e, p, found, threat)
  missiles(s, w, e, p, found, threat)
  attack(s, w, e, p, found, threat)
}
