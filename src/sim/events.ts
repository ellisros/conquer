import type { GameEventKind, GameState } from './types'

export function pushEvent(s: GameState, kind: GameEventKind, a: number, b = -1, n = 0, x = -1, y = -1) {
  s.events.push({ seq: s.nextSeq++, t: s.time, kind, a, b, n, x, y })
  if (s.events.length > 200) s.events.splice(0, s.events.length - 200)
}

export function pushFx(s: GameState, fx: GameState['fx'][number]) {
  if (s.fx.length < 400) s.fx.push(fx)
}
