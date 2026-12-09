import { deserialize, serialize, type SavedGame } from '../sim/save'
import type { GameState } from '../sim/types'
import type { World } from '../world/types'

const KEY = 'conquer.save.v2'
const SETUP_KEY = 'conquer.setup.v2'

export interface SaveFile {
  v: 2
  savedAt: number
  game: SavedGame
}

export function writeSave(state: GameState): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 2, savedAt: Date.now(), game: serialize(state) } satisfies SaveFile))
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
    return f.v === 2 && f.game?.ownerRle ? f : null
  } catch {
    return null
  }
}

export const restore = (f: SaveFile, world: World) => deserialize(f.game, world)

export function clearSave() {
  localStorage.removeItem(KEY)
}

export function readSetup<T>(): Partial<T> {
  try { return JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}') } catch { return {} }
}

export function writeSetup(v: unknown) {
  try { localStorage.setItem(SETUP_KEY, JSON.stringify(v)) } catch { /* storage full or blocked: settings just won't persist */ }
}
