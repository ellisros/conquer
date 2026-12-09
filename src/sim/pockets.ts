import type { World } from '../world/types'
import { B } from './balance'
import { pushEvent, pushFx } from './events'
import { inCrater } from './missiles'
import { setOwner } from './territory'
import type { GameState } from './types'

const scratch = new WeakMap<World, { comp: Int32Array; stack: Int32Array }>()

/**
 * Land pockets completely enclosed by one empire (no coast, no third party) collapse into it:
 * unclaimed holes, and cut-off enclaves of other countries smaller than half their territory.
 * One labelling pass over the land; cheap enough to run every few seconds.
 */
export function collapsePockets(s: GameState, w: World) {
  let sc = scratch.get(w)
  if (!sc) scratch.set(w, (sc = { comp: new Int32Array(w.w * w.h), stack: new Int32Array(w.w * w.h) }))
  const { comp, stack } = sc
  comp.fill(-1)
  const { owner } = s
  const land = w.land
  const W = w.w, H = w.h
  const annex = new Map<number, number>() // component -> new owner value
  const info: { x: number; y: number; n: number; from: number; to: number }[] = []
  const OFF = [-1, 1, -W, W]
  let c = 0
  for (let p0 = 0; p0 < land.length; p0++) {
    if (!w.land[p0] || comp[p0] >= 0) continue
    const v = owner[p0]
    let top = 0, size = 0, sx = 0, sy = 0, around = -2, open = false
    stack[top++] = p0; comp[p0] = c
    while (top) {
      const p = stack[--top]
      size++
      const x = p % W, y = (p / W) | 0
      sx += x; sy += y
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { open = true; continue }
      for (let k = 0; k < 4; k++) {
        const q = p + OFF[k]
        if (!w.land[q]) { open = true; continue }
        const o = owner[q]
        if (o !== v) { if (around === -2) around = o; else if (around !== o) around = -1; continue }
        if (comp[q] < 0) { comp[q] = c; stack[top++] = q }
      }
    }
    if (!open && around > 0 && size <= B.POCKET_MAX && !(v === 0 && inCrater(s, sx / size, sy / size))) {
      const taker = s.empires[around - 1]
      const ok = v === 0 ? true : size < s.empires[v - 1].pixels * 0.5 && size <= taker.pixels * 0.25
      if (ok && taker.alive) { annex.set(c, around); info.push({ x: Math.round(sx / size), y: Math.round(sy / size), n: size, from: v - 1, to: around - 1 }) }
    }
    c++
  }
  if (!annex.size) return
  for (let p = 0; p < land.length; p++) {
    const to = comp[p] >= 0 ? annex.get(comp[p]) : undefined
    if (to !== undefined) setOwner(s, w, p, to)
  }
  for (const k of info) {
    s.empires[k.to].pockets++
    pushEvent(s, 'annex', k.to, k.from, k.n, k.x, k.y)
    pushFx(s, { k: 'annex', x: k.x, y: k.y, n: k.n, c: k.to })
  }
}
