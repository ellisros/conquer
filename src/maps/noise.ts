export function hash(x: number, y: number, s: number): number {
  let h = (x * 374761393 + y * 668265263 + s * 144665) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export function valueNoise(x: number, y: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y)
  const fx = x - xi, fy = y - yi
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy)
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

export function fbm(x: number, y: number, s: number, octaves = 5): number {
  let sum = 0, amp = 0.5, f = 1
  for (let o = 0; o < octaves; o++) { sum += amp * valueNoise(x * f, y * f, s + o * 17); amp *= 0.5; f *= 2 }
  return sum
}
