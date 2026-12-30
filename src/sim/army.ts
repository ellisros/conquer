import type { ActionResult } from './attacks'
import { B } from './balance'
import type { Empire, GameState } from './types'

/** Mercenaries: a gold sink that turns a treasury into troops right now, up to a hard ceiling. */
export function hireOffer(e: Empire): { troops: number; cost: number } {
  const room = Math.max(0, e.pop * B.HIRE_CEILING - e.troops - e.away)
  const troops = Math.floor(Math.min(room, e.pop * B.HIRE_BATCH))
  return { troops, cost: Math.ceil(troops * B.HIRE_PRICE * e.mods.hire) }
}

export function hire(s: GameState, id: number): ActionResult {
  const e = s.empires[id]
  const o = hireOffer(e)
  if (o.troops < 10) return { ok: false, reason: 'Your army is already as large as your people allow' }
  if (e.gold < o.cost) return { ok: false, reason: `Hiring ${o.troops} troops costs ${o.cost} gold` }
  e.gold -= o.cost
  e.troops += o.troops
  return { ok: true }
}
