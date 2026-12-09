import type { GameState } from '../sim/types'

const KEY = 'conquer.save.v1'
const SETUP_KEY = 'conquer.setup.v1'

export interface SaveFile {
  v: 1
  savedAt: number
  state: GameState
}

export function writeSave(state: GameState): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, savedAt: Date.now(), state } satisfies SaveFile))
    return true
  } catch {
    return false
  }
}

export function readSave(): SaveFile | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const f = JSON.parse(raw) as SaveFile
    return f.v === 1 && f.state?.territories ? f : null
  } catch {
    return null
  }
}

export function clearSave() {
  localStorage.removeItem(KEY)
}

export function readSetup<T>(): Partial<T> {
  try { return JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}') } catch { return {} }
}

export function writeSetup(v: unknown) {
  try { localStorage.setItem(SETUP_KEY, JSON.stringify(v)) } catch { /* storage full or blocked: settings just won't persist */ }
}
