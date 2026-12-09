/** Binary min-heap of (key, value, depth) triples. */
export class MinHeap {
  keys: number[] = []
  vals: number[] = []
  deps: number[] = []
  popDepth = 0

  get size() { return this.keys.length }

  push(key: number, val: number, dep = 0) {
    let i = this.keys.length
    this.keys.push(key); this.vals.push(val); this.deps.push(dep)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.keys[p] <= key) break
      this.swap(i, p); i = p
    }
  }

  /** Removes and returns the smallest value; its depth lands in `popDepth`. */
  pop(): number {
    const val = this.vals[0]
    this.popDepth = this.deps[0]
    const lk = this.keys.pop()!, lv = this.vals.pop()!, ld = this.deps.pop()!
    const n = this.keys.length
    if (n > 0) {
      this.keys[0] = lk; this.vals[0] = lv; this.deps[0] = ld
      let i = 0
      for (;;) {
        const l = 2 * i + 1, r = l + 1
        let m = i
        if (l < n && this.keys[l] < this.keys[m]) m = l
        if (r < n && this.keys[r] < this.keys[m]) m = r
        if (m === i) break
        this.swap(i, m); i = m
      }
    }
    return val
  }

  private swap(a: number, b: number) {
    const k = this.keys[a]; this.keys[a] = this.keys[b]; this.keys[b] = k
    const v = this.vals[a]; this.vals[a] = this.vals[b]; this.vals[b] = v
    const d = this.deps[a]; this.deps[a] = this.deps[b]; this.deps[b] = d
  }
}

/** A* on a w×h grid, 8-way moves. Returns cell indices start..goal, or null. */
export function astar(w: number, h: number, start: number, goal: number, passable: (cell: number) => boolean, maxNodes = 80000): number[] | null {
  if (!passable(start) || !passable(goal)) return null
  const g = new Map<number, number>()
  const from = new Map<number, number>()
  const open = new MinHeap()
  const gx = goal % w, gy = (goal / w) | 0
  const hEst = (c: number) => {
    const dx = Math.abs((c % w) - gx), dy = Math.abs(((c / w) | 0) - gy)
    return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy)
  }
  g.set(start, 0)
  open.push(hEst(start), start)
  const closed = new Set<number>()
  let expanded = 0
  while (open.size && expanded++ < maxNodes) {
    const c = open.pop()
    if (c === goal) {
      const path = [c]
      let p = c
      while (from.has(p)) { p = from.get(p)!; path.push(p) }
      return path.reverse()
    }
    if (closed.has(c)) continue
    closed.add(c)
    const x = c % w, y = (c / w) | 0
    const gc = g.get(c)!
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const n = ny * w + nx
      if (closed.has(n) || !passable(n)) continue
      if (dx && dy && (!passable(y * w + nx) || !passable(ny * w + x))) continue
      const ng = gc + (dx && dy ? Math.SQRT2 : 1)
      if (ng < (g.get(n) ?? Infinity)) { g.set(n, ng); from.set(n, c); open.push(ng + hEst(n), n) }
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
