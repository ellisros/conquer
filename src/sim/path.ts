/** Binary min-heap of (key, value, depth) triples. */
export class MinHeap {
  keys: number[] = []
  vals: number[] = []
  deps: number[] = []
  popDepth = 0

  get size() { return this.keys.length }

  push(key: number, val: number, dep = 0) {
    const { keys, vals, deps } = this
    let i = keys.length
    keys.push(key); vals.push(val); deps.push(dep)
    // Move a hole up instead of swapping: half the writes.
    while (i > 0) {
      const p = (i - 1) >> 1
      if (keys[p] <= key) break
      keys[i] = keys[p]; vals[i] = vals[p]; deps[i] = deps[p]
      i = p
    }
    keys[i] = key; vals[i] = val; deps[i] = dep
  }

  /** Removes and returns the smallest value; its depth lands in `popDepth`. */
  pop(): number {
    const { keys, vals, deps } = this
    const val = vals[0]
    this.popDepth = deps[0]
    const lk = keys.pop()!, lv = vals.pop()!, ld = deps.pop()!
    const n = keys.length
    if (n > 0) {
      let i = 0
      for (;;) {
        const l = 2 * i + 1, r = l + 1
        if (l >= n) break
        const m = r < n && keys[r] < keys[l] ? r : l
        if (keys[m] >= lk) break
        keys[i] = keys[m]; vals[i] = vals[m]; deps[i] = deps[m]
        i = m
      }
      keys[i] = lk; vals[i] = lv; deps[i] = ld
    }
    return val
  }
}

// Search scratch, grown to the largest grid seen. A cell's entries count only if its stamp is current.
let G = new Float64Array(0), FROM = new Int32Array(0), STAMP = new Int32Array(0), FLAG = new Uint8Array(0)
let run = 0
const OPEN = 1, BLOCKED = 2, CLOSED = 4

/** A* on a w×h grid, 8-way moves. Returns cell indices start..goal, or null. */
export function astar(w: number, h: number, start: number, goal: number, passable: (cell: number) => boolean, maxNodes = 80000): number[] | null {
  if (!passable(start) || !passable(goal)) return null
  const size = w * h
  if (G.length < size) { G = new Float64Array(size); FROM = new Int32Array(size); STAMP = new Int32Array(size); FLAG = new Uint8Array(size); run = 0 }
  run++
  /** Flags of a cell, asking `passable` once per search. */
  const look = (c: number) => {
    if (STAMP[c] !== run) { STAMP[c] = run; G[c] = Infinity; FROM[c] = -1; FLAG[c] = passable(c) ? OPEN : BLOCKED }
    return FLAG[c]
  }
  const open = new MinHeap()
  const gx = goal % w, gy = (goal / w) | 0
  const hEst = (c: number) => {
    const dx = Math.abs((c % w) - gx), dy = Math.abs(((c / w) | 0) - gy)
    return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy)
  }
  look(start)
  G[start] = 0
  open.push(hEst(start), start)
  let expanded = 0
  while (open.size && expanded++ < maxNodes) {
    const c = open.pop()
    if (c === goal) {
      const path = [c]
      let p = c
      while (FROM[p] >= 0) { p = FROM[p]; path.push(p) }
      return path.reverse()
    }
    if (FLAG[c] & CLOSED) continue
    FLAG[c] |= CLOSED
    const x = c % w, y = (c / w) | 0
    const gc = G[c]
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const n = ny * w + nx
      if (look(n) !== OPEN) continue
      if (dx && dy && ((look(y * w + nx) | look(ny * w + x)) & BLOCKED)) continue
      const ng = gc + (dx && dy ? Math.SQRT2 : 1)
      if (ng < G[n]) { G[n] = ng; FROM[n] = c; open.push(ng + hEst(n), n) }
    }
  }
  return null
}

/** Drops interior points that sit on a (nearly) straight line, keeping routes light to draw. */
export function simplify(pts: number[], tol = 0.8): number[] {
  if (pts.length <= 4) return pts
  const out = [pts[0], pts[1]]
  let ax = pts[0], ay = pts[1]
  for (let i = 2; i < pts.length - 2; i += 2) {
    const bx = pts[i], by = pts[i + 1], cx = pts[i + 2], cy = pts[i + 3]
    const area = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))
    const len = Math.hypot(cx - ax, cy - ay) || 1
    if (area / len > tol) { out.push(bx, by); ax = bx; ay = by }
  }
  out.push(pts[pts.length - 2], pts[pts.length - 1])
  return out
}
