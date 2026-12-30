import { NAV_CELL, type Landmass, type World, type WorldRaw } from './types'

export function decodeLand(raw: WorldRaw): Uint8Array {
  const land = new Uint8Array(raw.w * raw.h)
  let p = 0, v = 0
  for (const r of raw.rle) { if (v) land.fill(1, p, p + r); p += r; v ^= 1 }
  return land
}

/** Derives ocean navigation grid and landmass labels from a land mask. */
export function prepareWorld(id: string, name: string, w: number, h: number, land: Uint8Array, latOf: (y: number) => number): World {
  let landCount = 0
  for (let i = 0; i < land.length; i++) landCount += land[i]

  // Ocean grid: a cell is sailable if (almost) no land touches it; keep only big connected bodies.
  const navW = Math.ceil(w / NAV_CELL), navH = Math.ceil(h / NAV_CELL)
  const hits = new Uint8Array(navW * navH)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (land[y * w + x]) { const c = ((y / NAV_CELL) | 0) * navW + ((x / NAV_CELL) | 0); if (hits[c] < 255) hits[c]++ }
  }
  const nav = new Uint8Array(navW * navH)
  const seen = new Uint8Array(navW * navH)
  const stack: number[] = []
  let seas = 0
  for (let s = 0; s < nav.length; s++) {
    if (seen[s] || hits[s] > 2) continue
    const comp: number[] = []
    seen[s] = 1; stack.push(s)
    while (stack.length) {
      const c = stack.pop()!
      comp.push(c)
      const x = c % navW, y = (c / navW) | 0
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= navW || ny >= navH) continue
        const n = ny * navW + nx
        if (!seen[n] && hits[n] <= 2) { seen[n] = 1; stack.push(n) }
      }
    }
    if (comp.length >= 300) { seas = Math.min(255, seas + 1); for (const c of comp) nav[c] = seas }
  }

  // Landmasses (8-connected).
  const mass = new Uint16Array(w * h)
  const masses: Landmass[] = []
  const q = new Int32Array(landCount)
  for (let s = 0; s < land.length; s++) {
    if (!land[s] || mass[s]) continue
    const label = masses.length + 1
    if (label > 65000) break
    let head = 0, tail = 0, n = 0
    const samples: number[] = []
    q[tail++] = s; mass[s] = label
    while (head < tail) {
      const p = q[head++]
      if (n++ % 16 === 0) samples.push(p)
      const x = p % w, y = (p / w) | 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const m = ny * w + nx
        if (land[m] && !mass[m]) { mass[m] = label; q[tail++] = m }
      }
    }
    masses.push({ id: label, size: n, samples: Int32Array.from(samples) })
  }
  return { id, name, w, h, land, landCount, latOf, nav, navW, navH, mass, masses }
}

export function buildFromRaw(raw: WorldRaw): World {
  const latOf = (y: number) => {
    const m = raw.rawTop - y * raw.rawPerPx
    return ((2.5 * Math.atan(Math.exp(m / 1.25)) - (5 * Math.PI) / 8) * 180) / Math.PI
  }
  return prepareWorld(raw.id, raw.name, raw.w, raw.h, decodeLand(raw), latOf)
}
