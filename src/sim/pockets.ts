import type { World } from '../world/types'
import { B } from './balance'
import { pushEvent, pushFx } from './events'
import { inCrater } from './missiles'
import { hasRule } from './nation'
import { setOwner } from './territory'
import type { GameState } from './types'

/** Visit marks per world; every flood gets a fresh, ever-growing id so nothing needs clearing. */
const scratch = new WeakMap<World, { seen: Int32Array; next: number }>()

/**
 * Land pockets completely enclosed by one empire (no coast, no third party) collapse into it:
 * unclaimed holes, and cut-off enclaves of other countries smaller than half their territory.
 *
 * The topmost-leftmost pixel of a pocket always has its encloser on the left and above, so floods
 * start only from such pixels along borders, and stop as soon as a region turns out not to be a pocket.
 */
export function collapsePockets(s: GameState, w: World) {
  if (hasRule(s, 'noPockets')) return
  let sc = scratch.get(w)
  if (!sc || sc.next > 2e9) scratch.set(w, (sc = { seen: new Int32Array(w.w * w.h), next: 1 }))
  const { seen } = sc
  const { owner } = s
  const { land } = w
  const W = w.w, H = w.h
  const OFF = [-1, 1, -W, W]
  const first = sc.next
  const found: { px: number[]; min: number; x: number; y: number; from: number; to: number }[] = []
  for (const taker of s.empires) {
    if (!taker.alive) continue
    const t = taker.id + 1
    for (const e of taker.edge) {
      const p0 = e + 1
      if (p0 % W === 0 || p0 < W || !land[p0] || seen[p0] >= first) continue
      const v = owner[p0]
      if (v === t || owner[p0 - W] !== t) continue
      const id = sc.next++
      const px = [p0]
      seen[p0] = id
      let ok = true, min = p0, sx = 0, sy = 0
      for (let head = 0; head < px.length && ok; head++) {
        const p = px[head]
        const x = p % W, y = (p / W) | 0
        sx += x; sy += y
        if (p < min) min = p
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || px.length > B.POCKET_MAX) { ok = false; break }
        for (let k = 0; k < 4; k++) {
          const q = p + OFF[k]
          const o = owner[q]
          if (!land[q] || (o !== v && o !== t)) { ok = false; break }
          if (o !== v || seen[q] === id) continue
          // Reached a region already ruled out: this one is part of it.
          if (seen[q] >= first) { ok = false; break }
          seen[q] = id; px.push(q)
        }
      }
      const n = px.length
      if (!ok || (v === 0 && inCrater(s, sx / n, sy / n))) continue
      if (v && !(n < s.empires[v - 1].pixels * 0.5 && n <= taker.pixels * 0.25)) continue
      // An army still fighting its way out (paratroopers) holds its ground.
      if (v && s.attacks.some((a) => a.attacker === v - 1 && a.lx >= 0 && seen[a.ly * W + a.lx] === id)) continue
      found.push({ px, min, x: Math.round(sx / n), y: Math.round(sy / n), from: v - 1, to: t - 1 })
    }
  }
  found.sort((a, b) => a.min - b.min)
  // Annex in map order: edge lists, and so every later random pick from them, depend on it.
  const cells = found.flatMap((k) => k.px.map((p) => ({ p, to: k.to + 1 }))).sort((a, b) => a.p - b.p)
  for (const c of cells) setOwner(s, w, c.p, c.to)
  for (const k of found) {
    const n = k.px.length
    s.empires[k.to].pockets++
    pushEvent(s, 'annex', k.to, k.from, n, k.x, k.y)
    pushFx(s, { k: 'annex', x: k.x, y: k.y, n, c: k.to })
  }
}
