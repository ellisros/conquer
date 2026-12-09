export function fmt(n: number): string {
  const v = Math.max(0, n)
  if (v >= 1e6) return (v / 1e6).toFixed(v >= 1e7 ? 1 : 2) + 'M'
  if (v >= 1e4) return (v / 1e3).toFixed(1) + 'K'
  if (v >= 1e3) return (v / 1e3).toFixed(2) + 'K'
  return Math.floor(v).toString()
}

export function clock(sec: number): string {
  const s = Math.floor(sec)
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`
}
