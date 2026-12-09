import { retreat, type ActionResult } from './attacks'
import { B } from './balance'
import { pushEvent } from './events'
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
  const temper = { warlord: -0.25, opportunist: -0.1, builder: 0.1, trader: 0.2, turtle: 0.25 }[d.persona]
  return Math.max(0, Math.min(0.95, will + temper))
}

/** `from` asks `to` for peace; an AI answers at once. Players answer offers from the HUD. */
export function proposePeace(s: GameState, from: number, to: number): ActionResult & { accepted?: boolean } {
  const d = s.empires[to]
  if (s.over || !d?.alive || to === from) return { ok: false, reason: 'Nobody to make peace with' }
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
  pushEvent(s, 'betrayal', by, other)
}

export function stepDiplomacy(s: GameState) {
  for (const p of [...s.pacts]) {
    if (p.until > s.time && s.empires[p.a].alive && s.empires[p.b].alive) continue
    s.pacts = s.pacts.filter((x) => x !== p)
    if (s.empires[p.a].alive && s.empires[p.b].alive) pushEvent(s, 'pactEnd', p.a, p.b)
  }
  s.offers = s.offers.filter((o) => o.until > s.time && s.empires[o.from].alive && s.empires[o.to].alive)
}
