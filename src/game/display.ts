/** Graphics and interface preferences, kept on this device. */
export interface Display {
  /** render resolution relative to the screen */
  scale: number
  /** frames per second, 0 = as fast as the screen */
  fps: number
  shake: boolean
  flash: boolean
  sparkle: boolean
  labels: boolean
  troops: boolean
  floaters: boolean
  icons: boolean
  /** HUD size */
  ui: number
  feed: boolean
  /** left-clicking a border attacks at once; off = clicks only inspect */
  quickAttack: boolean
  /** pause when a missile is heading for you */
  pauseOnMissile: boolean
}

const KEY = 'conquer.display.v1'
const DEFAULTS: Display = { scale: 1, fps: 0, shake: true, flash: true, sparkle: true, labels: true, troops: true, floaters: true, icons: true, ui: 1, feed: true, quickAttack: true, pauseOnMissile: false }

function read(): Display {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Display>) } } catch { return { ...DEFAULTS } }
}

export const display: Display = read()
const listeners = new Set<() => void>()

export function setDisplay(patch: Partial<Display>) {
  Object.assign(display, patch)
  try { localStorage.setItem(KEY, JSON.stringify(display)) } catch { /* not persisted */ }
  document.documentElement.style.fontSize = `${16 * display.ui}px`
  listeners.forEach((f) => f())
}
export const onDisplay = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export const resetDisplay = () => setDisplay(DEFAULTS)
