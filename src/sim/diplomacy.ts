import type { World } from '../world/types'
import { retreat, startAttack, type ActionResult } from './attacks'
import { B } from './balance'
import { pushEvent } from './events'
import { borders, hasRule } from './nation'
import { draw } from './rng'
import type { GameState } from './types'

/** Peace treaties: while one runs, neither side may attack the other. They expire on their own. */

export const pactWith = (s: GameState, a: number, b: number) =>
  s.pacts.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a))

export const atPeace = (s: GameState, a: number, b: number) => a >= 0 && b >= 0 && !!pactWith(s, a, b)

/** Signing ends any fighting between the two: surviving troops come home. */
function sign(s: GameState, a: number, b: number) {
  for (const x of [...s.attacks]) if ((x.attacker === a && x.target === b) || (x.attacker === b && x.target === a)) retreat(s, x.id)
  const old = pactWith(s, a, b)
  if (old) old.until = s.time + B.PACT_TIME
  else s.pacts.push({ a, b, until: s.time + B.PACT_TIME })
  s.offers = s.offers.filter((o) => !((o.from === a && o.to === b) || (o.from === b && o.to === a)))
  pushEvent(s, 'pact', a, b, B.PACT_TIME)
}

/**
 * How willing `to` is to make peace with `from`, 0..1. Countries busy fighting someone else, or
 * facing a stronger army, want peace; warlords and anyone just attacked by `from` don't.
 */
export function peaceWill(s: GameState, from: number, to: number): number {
  const a = s.empires[from], d = s.empires[to]
  const ratio = a.troops / Math.max(10, d.troops)
  let will = 0.25 + Math.min(0.45, (ratio - 0.6) * 0.5)
  const busy = s.attacks.some((x) => (x.attacker === to && x.target >= 0 && x.target !== from) || (x.target === to && x.attacker !== from))
  if (busy) will += 0.3
  if (s.attacks.some((x) => x.attacker === from && x.target === to)) will -= 0.35
  else if (d.hitBy === from && s.time - d.hitAt < 60) will -= 0.25
  if (d.betrayedBy === from) will -= 0.5
  if (a.isPlayer) will += d.opinion / 180
  const temper = { warlord: -0.25, opportunist: -0.1, builder: 0.1, trader: 0.2, turtle: 0.25 }[d.persona]
  return Math.max(0, Math.min(0.95, will + temper))
}

/** `from` asks `to` for peace; an AI answers at once. Players answer offers from the HUD. */
export function proposePeace(s: GameState, from: number, to: number): ActionResult & { accepted?: boolean } {
  const d = s.empires[to]
  if (s.over || !d?.alive || to === from) return { ok: false, reason: 'Nobody to make peace with' }
  if (hasRule(s, 'noPeace')) return { ok: false, reason: 'No treaties in this match' }
  const now = s.time
  const ask = s.asks.find((q) => q.from === from && q.to === to)
  if (ask && now - ask.t < B.PACT_RETRY) return { ok: false, reason: `${d.name} won't hear you again for ${Math.ceil(B.PACT_RETRY - (now - ask.t))} s` }
  if (ask) ask.t = now; else s.asks.push({ from, to, t: now })
  const yes = draw(s) < peaceWill(s, from, to)
  if (yes) {
    sign(s, from, to)
  }
  return { ok: true, accepted: yes }
}

/** An AI offers peace to the player (answered with acceptOffer / declineOffer). */
export function offerPeace(s: GameState, from: number, to: number) {
  if (atPeace(s, from, to) || s.offers.some((o) => o.from === from && o.to === to)) return
  s.offers.push({ from, to, until: s.time + 25 })
  pushEvent(s, 'offer', from, to)
}

export function acceptOffer(s: GameState, from: number, to: number): ActionResult {
  if (!s.offers.some((o) => o.from === from && o.to === to)) return { ok: false, reason: 'That offer has expired' }
  sign(s, from, to)
  return { ok: true }
}

export function declineOffer(s: GameState, from: number, to: number) {
  s.offers = s.offers.filter((o) => !(o.from === from && o.to === to))
}

/** Tearing up a treaty: allowed, but the victim (and its friends' trust) remember. */
export function breakPact(s: GameState, by: number, other: number) {
  const p = pactWith(s, by, other)
  if (!p) return
  s.pacts = s.pacts.filter((x) => x !== p)
  s.empires[other].betrayedBy = by
  // The whole world hears about it when the player does this; a broken alliance is worse.
  if (s.empires[by].isPlayer) for (const e of s.empires) e.opinion = Math.max(-100, e.opinion - (e.id === other ? 60 : p.ally ? 20 : 8))
  pushEvent(s, 'betrayal', by, other)
}

/** How likely a country is to turn its treaty with the player into an alliance. */
export function allyWill(s: GameState, from: number, to: number): number {
  const d = s.empires[to]
  if (!pactWith(s, from, to) || d.opinion < B.ALLY_OPINION) return 0
  const ratio = s.empires[from].troops / Math.max(10, d.troops)
  return Math.max(0, Math.min(0.95, 0.2 + d.opinion / 110 + Math.min(0.25, (ratio - 0.7) * 0.3) + { warlord: -0.15, opportunist: -0.05, builder: 0.1, trader: 0.15, turtle: 0.1 }[d.persona]))
}

export function proposeAlliance(s: GameState, from: number, to: number): ActionResult & { accepted?: boolean } {
  const p = pactWith(s, from, to), d = s.empires[to]
  if (!p) return { ok: false, reason: 'Sign a peace treaty first' }
  if (p.ally) return { ok: false, reason: 'You are already allies' }
  if (d.opinion < B.ALLY_OPINION) return { ok: false, reason: `${d.name} doesn't know you well enough: send gifts first` }
  const ask = s.asks.find((q) => q.from === from && q.to === to)
  if (ask && s.time - ask.t < B.PACT_RETRY) return { ok: false, reason: `${d.name} won't hear you again for ${Math.ceil(B.PACT_RETRY - (s.time - ask.t))} s` }
  if (ask) ask.t = s.time; else s.asks.push({ from, to, t: s.time })
  const accepted = draw(s) < allyWill(s, from, to)
  if (accepted) { p.ally = true; p.until = s.time + B.ALLY_TIME; pushEvent(s, 'ally', from, to, B.ALLY_TIME) }
  return { ok: true, accepted }
}

/** Presents buy goodwill: more for gifts that matter to the receiver. */
export function gift(s: GameState, from: number, to: number, kind: 'gold' | 'troops', amount: number): ActionResult {
  const e = s.empires[from], d = s.empires[to]
  amount = Math.floor(Math.min(amount, e[kind]))
  if (s.over || !d?.alive || from === to) return { ok: false, reason: 'Nobody to give to' }
  if (amount < 10) return { ok: false, reason: `Not enough ${kind}` }
  e[kind] -= amount; d[kind] += amount
  if (kind === 'troops') { e.pop -= amount; d.pop += amount }
  const worth = amount / Math.max(100, kind === 'gold' ? 150 + d.income * 40 : d.troops * 0.5)
  d.opinion = Math.min(100, d.opinion + Math.min(40, 4 + worth * 25))
  pushEvent(s, 'aid', from, to, amount)
  return { ok: true }
}

/** Your money or your land: only frightened countries pay, and they remember. */
export function demandTribute(s: GameState, from: number, to: number): ActionResult & { paid?: number } {
  const e = s.empires[from], d = s.empires[to]
  if (s.over || !d?.alive || from === to) return { ok: false, reason: 'Nobody to threaten' }
  if ((e.opsAt[`tribute${to}`] ?? 0) > s.time) return { ok: false, reason: `Give them ${Math.ceil(e.opsAt[`tribute${to}`] - s.time)} s to recover first` }
  e.opsAt[`tribute${to}`] = s.time + 90
  const ratio = (e.troops + e.away) / Math.max(10, d.troops + d.away)
  d.opinion = Math.max(-100, d.opinion - 20)
  if (draw(s) > Math.min(0.9, (ratio - 1.5) * 0.35)) return { ok: true, paid: 0 }
  const paid = Math.round(d.gold * 0.3)
  d.gold -= paid; e.gold += paid
  return { ok: true, paid }
}

/** Every ally that borders the target joins in. Returns how many marched. */
export function callAllies(s: GameState, w: World, id: number, target: number): number {
  let n = 0
  for (const p of s.pacts) {
    if (!p.ally || (p.a !== id && p.b !== id)) continue
    const f = s.empires[p.a === id ? p.b : p.a]
    if (f.id === target || !f.alive || f.isPlayer || f.troops < 60 || !borders(s, w, f, target)) continue
    const t = s.empires[target]
    if (startAttack(s, w, f.id, target, f.troops * 0.45, t.sx / t.pixels, t.sy / t.pixels).ok) { n++; f.opinion -= 6 }
  }
  return n
}

export function stepDiplomacy(s: GameState) {
  for (const p of [...s.pacts]) {
    if (p.until > s.time && s.empires[p.a].alive && s.empires[p.b].alive) continue
    s.pacts = s.pacts.filter((x) => x !== p)
    if (s.empires[p.a].alive && s.empires[p.b].alive) pushEvent(s, 'pactEnd', p.a, p.b)
  }
  s.offers = s.offers.filter((o) => o.until > s.time && s.empires[o.from].alive && s.empires[o.to].alive)
}
