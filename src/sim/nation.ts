import type { World } from '../world/types'
import type { ActionResult } from './attacks'
import { startAttack } from './attacks'
import { B, BUILDINGS, RANKS } from './balance'
import { addPower, removeBuilding } from './buildings'
import { MUTATORS, OPS, POLICIES, TECHS, TECH_BRANCHES, TECH_COST, TECH_TIME, TRAITS, type Rule, type Tech } from './content'
import { pactWith } from './diplomacy'
import { pushEvent, pushFx } from './events'
import { sumMods, type Fx } from './mods'
import { draw } from './rng'
import { off8 } from './territory'
import { BUILDING_TYPES, type Empire, type GameState } from './types'

/** What makes countries different: research, policies, traits, timed effects and spies. */

const techById = new Map(TECHS.map((t) => [t.id, t]))
const traitById = new Map(TRAITS.map((t) => [t.id, t]))
const policyById = new Map(POLICIES.map((t) => [t.id, t]))
const mutatorById = new Map(MUTATORS.map((t) => [t.id, t]))
export const techOf = (id: string) => techById.get(id)
export const traitOf = (id: string) => traitById.get(id)
export const policyOf = (id: string) => policyById.get(id)

export const hasRule = (s: GameState, r: Rule) => !!s.config.mutators?.some((id) => mutatorById.get(id)?.rule === r)

/** Everything currently acting on an empire, with where it comes from. */
export function sources(s: GameState, e: Empire): { name: string; fx: Fx; n: number }[] {
  const out: { name: string; fx: Fx; n: number }[] = []
  const add = (name: string, fx?: Fx, n = 1) => { if (fx && n) out.push({ name, fx, n }) }
  add(traitById.get(e.trait)?.name ?? '', traitById.get(e.trait)?.fx)
  for (const id of e.techs) add(techById.get(id)?.name ?? '', techById.get(id)?.fx)
  for (const id of e.policies) add(policyById.get(id)?.name ?? '', policyById.get(id)?.fx)
  for (const t of BUILDING_TYPES) add(BUILDINGS[t].name, BUILDINGS[t].fx, Math.min(BUILDINGS[t].cap ?? Infinity, e.power[t]))
  for (const b of e.buffs) if (b.until > s.time) add(b.name, b.fx)
  const sprawl = Math.max(0, e.pixels / s.landCount - B.SPRAWL_FROM) * B.SPRAWL
  if (sprawl) add('Overextension', { tax: -sprawl, train: -sprawl, speed: -sprawl })
  for (const id of s.config.mutators ?? []) {
    const m = mutatorById.get(id)
    if (m && (!m.side || (m.side === 'me') === e.isPlayer)) add(m.name, m.fx)
  }
  return out
}

export function refreshMods(s: GameState, e: Empire) { e.mods = sumMods(sources(s, e)) }

export function addBuff(s: GameState, e: Empire, id: string, name: string, good: boolean, secs: number, fx: Fx) {
  e.buffs = e.buffs.filter((b) => b.id !== id)
  e.buffs.push({ id, name, good, until: s.time + secs, fx })
  refreshMods(s, e)
}

// ---- research -------------------------------------------------------------------

export function techState(e: Empire, t: Tech): 'known' | 'open' | 'locked' {
  if (e.techs.includes(t.id)) return 'known'
  return t.tier === 0 || e.techs.includes(TECHS.find((o) => o.branch === t.branch && o.tier === t.tier - 1)!.id) ? 'open' : 'locked'
}

export function startResearch(s: GameState, id: number, tech: string): ActionResult {
  const e = s.empires[id], t = techById.get(tech)
  if (!t || !e.alive || s.over) return { ok: false, reason: 'Nothing to research' }
  if (hasRule(s, 'noTech')) return { ok: false, reason: 'Research is disabled in this match' }
  if (e.research) return { ok: false, reason: `Already researching ${techById.get(e.research.id)?.name}` }
  if (techState(e, t) !== 'open') return { ok: false, reason: techState(e, t) === 'known' ? 'Already known' : 'Research the one before it first' }
  const cost = TECH_COST[t.tier]
  if (e.gold < cost) return { ok: false, reason: `${t.name} costs ${cost} gold` }
  e.gold -= cost
  e.research = { id: tech, left: TECH_TIME[t.tier], total: TECH_TIME[t.tier] }
  return { ok: true }
}

export function learn(s: GameState, e: Empire, tech: string) {
  if (e.techs.includes(tech)) return
  e.techs.push(tech)
  if (e.research?.id === tech) e.research = null
  refreshMods(s, e)
  pushEvent(s, 'tech', e.id, -1, TECHS.findIndex((t) => t.id === tech))
}

/** The next technology worth buying: cheapest first, leaning toward a favourite branch. */
export function pickTech(s: GameState, e: Empire, favourite: string): Tech | null {
  let best: Tech | null = null, bs = Infinity
  for (const branch of TECH_BRANCHES) {
    const t = TECHS.find((o) => o.branch === branch && !e.techs.includes(o.id))
    if (!t) continue
    const score = TECH_COST[t.tier] * (branch === favourite ? 0.45 : 1) * (0.7 + draw(s) * 0.6)
    if (score < bs) { bs = score; best = t }
  }
  return best
}

// ---- policies ---------------------------------------------------------------------

export const policySlots = (e: Empire) => 1 + Math.floor((e.rank + 1) / 2)
export const RANK_FOR_SLOT = (slot: number) => RANKS[Math.max(0, slot * 2 - 1)]?.name

export function togglePolicy(s: GameState, id: number, policy: string): ActionResult {
  const e = s.empires[id]
  if (!policyById.has(policy) || !e.alive || s.over) return { ok: false, reason: 'No such policy' }
  if (s.time < e.policyAt) return { ok: false, reason: `Parliament needs ${Math.ceil(e.policyAt - s.time)} s before the next vote` }
  if (e.policies.includes(policy)) e.policies = e.policies.filter((p) => p !== policy)
  else {
    if (e.policies.length >= policySlots(e)) return { ok: false, reason: 'No free policy slot: drop one first or rise in rank' }
    e.policies.push(policy)
    // Adopting starts the wait; dropping is free, so swapping costs one wait, not two.
    e.policyAt = s.time + B.POLICY_WAIT
  }
  refreshMods(s, e)
  return { ok: true }
}

// ---- spies --------------------------------------------------------------------------

export function opCost(s: GameState, op: string, target: number) {
  const o = OPS.find((x) => x.id === op)!
  return Math.round(o.cost * (1 + s.empires[target].pixels / 15000))
}
export function opOdds(s: GameState, id: number, target: number, op: string) {
  const o = OPS.find((x) => x.id === op)!
  return Math.max(0.05, Math.min(0.95, (o.odds * s.empires[id].mods.ops) / Math.sqrt(s.empires[target].mods.ops)))
}

/** Does `e` have land next to `other`? Sampled from the border. */
export function borders(s: GameState, w: World, e: Empire, other: number): boolean {
  const off = off8(w.w), step = Math.max(1, Math.floor(e.edge.length / 1500))
  for (let i = 0; i < e.edge.length; i += step) for (let k = 0; k < 4; k++) if (s.owner[e.edge[i] + off[k]] === other + 1) return true
  return false
}

export function runOp(s: GameState, w: World, id: number, target: number, op: string): ActionResult & { success?: boolean } {
  const e = s.empires[id], t = s.empires[target], o = OPS.find((x) => x.id === op)
  if (!o || s.over || !e.alive || !t?.alive || id === target) return { ok: false, reason: 'No target' }
  if (hasRule(s, 'noSpies')) return { ok: false, reason: 'Spies are disabled in this match' }
  if ((e.opsAt[op] ?? 0) > s.time) return { ok: false, reason: `Your agents need ${Math.ceil(e.opsAt[op] - s.time)} s before trying that again` }
  const cost = opCost(s, op, target)
  if (e.gold < cost) return { ok: false, reason: `${o.name} costs ${cost} gold` }
  // Refuse what cannot work before taking the money.
  const mine = s.buildings.filter((b) => b.owner === target)
  const copy = TECHS.find((x) => t.techs.includes(x.id) && techState(e, x) === 'open')
  const armies = s.attacks.filter((a) => a.attacker === target)
  if (op === 'sabotage' && !mine.length) return { ok: false, reason: 'They have no buildings' }
  if (op === 'blueprints' && !copy) return { ok: false, reason: 'They know nothing you could use next' }
  if (op === 'decapitate' && !armies.length) return { ok: false, reason: 'None of their armies are marching' }
  let bully: Empire | undefined
  if (op === 'flag') {
    bully = s.empires.filter((x) => x.alive && !x.isPlayer && x.id !== target && x.id !== id && x.troops > 100 && !pactWith(s, x.id, target)).sort((a, b) => b.troops - a.troops).slice(0, 12).find((x) => borders(s, w, x, target))
    if (!bully) return { ok: false, reason: 'They have no strong neighbour to provoke' }
  }
  e.gold -= cost
  e.opsAt[op] = s.time + o.wait
  const success = draw(s) < opOdds(s, id, target, op)
  if (!success) {
    if (t.isPlayer || e.isPlayer) t.opinion = Math.max(-100, t.opinion - 25)
    pushEvent(s, 'spied', id, target, OPS.indexOf(o))
    return { ok: true, success }
  }
  if (op === 'steal') { const n = Math.round(t.gold * 0.2); t.gold -= n; e.gold += n }
  else if (op === 'sabotage') {
    const b = mine.sort((a, c) => BUILDINGS[c.type].base * c.level - BUILDINGS[a.type].base * a.level)[0]
    pushFx(s, { k: 'blast', x: b.x, y: b.y, r: 5, c: id, w: 0 })
    removeBuilding(s, b.id)
  }
  else if (op === 'unrest') { t.pop *= 0.92; t.troops = Math.min(t.troops, t.pop); addBuff(s, t, 'unrest', 'Unrest', false, 40, { tax: -0.25 }) }
  else if (op === 'blueprints') learn(s, e, copy!.id)
  else if (op === 'poison') addBuff(s, t, 'poison', 'Poisoned supplies', false, 45, { train: -0.5 })
  else if (op === 'defect') { const n = t.troops * 0.08; t.troops -= n; t.pop -= n; e.troops += n; e.pop += n }
  else if (op === 'counterfeit') addBuff(s, t, 'counterfeit', 'Counterfeit money', false, 45, { tax: -0.4 })
  else if (op === 'decapitate') { for (const a of armies) { t.pop -= a.troops * 0.4; a.troops *= 0.6 } }
  else if (op === 'blackout') { for (const b of mine) b.off = Math.max(b.off, s.time + 20); addPower(s); refreshMods(s, t) }
  else if (op === 'plans') addBuff(s, t, 'plans', 'Leaked war plans', false, 60, { guard: -0.25 })
  else if (op === 'embezzle') addBuff(s, t, 'embezzle', 'Corrupt officials', false, 90, { build: 0.5 })
  else if (op === 'flag') startAttack(s, w, bully!.id, target, bully!.troops * 0.5, t.sx / t.pixels, t.sy / t.pixels)
  e.opsWon++
  pushEvent(s, 'spy', id, target, OPS.indexOf(o))
  return { ok: true, success }
}

// ---- clock -----------------------------------------------------------------------------

/** Research every step; everything else once a second. */
export function stepNations(s: GameState, dt: number, second: boolean) {
  if (second) addPower(s)
  for (const e of s.empires) {
    if (!e.alive) continue
    if (e.research) {
      e.research.left -= dt * e.mods.study
      if (e.research.left <= 0) learn(s, e, e.research.id)
    }
    if (!second) continue
    if (e.buffs.length) e.buffs = e.buffs.filter((b) => b.until > s.time)
    if (e.opinion) e.opinion += e.opinion > 0 ? -0.05 : 0.05
    refreshMods(s, e)
  }
  if (second && Math.round(s.time) % B.HISTORY_EVERY === 0) for (const e of s.empires) (s.history[e.id] ??= []).push(e.pixels)
}

