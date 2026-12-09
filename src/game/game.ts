import type { Scene } from '../render/mapView'
import type { MapData } from '../maps/types'
import { buildCity, buildFort, invade, retreat, routeTo, troopsNeeded, type ActionResult } from '../sim/actions'
import { B } from '../sim/balance'
import { PLAYER_ID, createGame } from '../sim/state'
import { step } from '../sim/step'
import type { GameState, MatchConfig } from '../sim/types'
import { writeSave } from './saves'

export const SPEEDS = [1, 2, 4, 8]

/** Owns the running match: fixed-step simulation, player actions and UI selection. Implements Scene for the renderer. */
export class Game implements Scene {
  state: GameState
  paused = false
  speed: number
  troopPct = 50
  selected = -1
  hover = -1
  /** bumps whenever React should re-render */
  version = 0
  toast: { id: number; text: string; tone: 'bad' | 'good' | 'info' } | null = null
  private toastId = 0
  private listeners = new Set<() => void>()
  private acc = 0
  private lastNotify = 0
  private lastSave = 0
  private lastSeq: number

  constructor(public map: MapData, state: GameState) {
    this.state = state
    this.speed = state.config.speed
    this.lastSeq = state.nextSeq
  }

  static create(map: MapData, config: MatchConfig): Game {
    return new Game(map, createGame(map, config))
  }

  get player() { return this.state.empires[PLAYER_ID] }

  ownerColor = (tid: number) => {
    const o = this.state.territories[tid].owner
    return o < 0 ? null : this.state.empires[o].color
  }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getVersion = () => this.version
  notify() { this.version++; this.listeners.forEach((f) => f()) }

  /** Advance by real elapsed seconds. */
  update(dt: number, nowMs: number) {
    if (!this.paused && !this.state.over) {
      this.acc = Math.min(this.acc + dt * this.speed, 30)
      let n = 0
      while (this.acc >= B.STEP && n++ < 400) { step(this.state, this.map); this.acc -= B.STEP }
      this.scanEvents()
    }
    if (nowMs - this.lastNotify > 160) { this.lastNotify = nowMs; this.notify() }
    if (nowMs - this.lastSave > 30000 && !this.state.over) { this.lastSave = nowMs; writeSave(this.state) }
  }

  save() { return writeSave(this.state) }

  private scanEvents() {
    for (const e of this.state.events) {
      if (e.seq < this.lastSeq) continue
      const name = (id: number) => (id < 0 ? 'Unclaimed land' : id === PLAYER_ID ? 'You' : this.state.empires[id].name)
      const place = e.territory >= 0 ? this.map.territories[e.territory].name : ''
      if (e.kind === 'conquer' && e.a === PLAYER_ID) this.say(`You conquered ${place}`, 'good')
      else if (e.kind === 'conquer' && e.b === PLAYER_ID) this.say(`${name(e.a)} captured ${place}`, 'bad')
      else if (e.kind === 'invade' && e.b === PLAYER_ID) this.say(`${name(e.a)} is invading ${place}!`, 'bad')
      else if (e.kind === 'repelled' && e.b === PLAYER_ID) this.say(`Repelled attack on ${place}`, 'good')
      else if (e.kind === 'repelled' && e.a === PLAYER_ID) this.say(`Invasion of ${place} failed`, 'bad')
      else if (e.kind === 'eliminated' && e.a !== PLAYER_ID) this.say(`${name(e.a)} has been destroyed`, 'info')
    }
    this.lastSeq = this.state.nextSeq
  }

  say(text: string, tone: 'bad' | 'good' | 'info' = 'info') {
    this.toast = { id: ++this.toastId, text, tone }
    this.notify()
  }

  setSpeed(s: number) { this.speed = s; this.paused = false; this.notify() }
  setPaused(p: boolean) { this.paused = p; this.notify() }
  setTroopPct(p: number) { this.troopPct = p; this.notify() }

  /** Army the player would commit with the current slider. */
  commit() { return this.player.army * (this.troopPct / 100) }

  /** Can the player invade this territory, and what would it take? */
  assess(tid: number) {
    const t = this.state.territories[tid]
    if (t.owner === PLAYER_ID) return null
    const route = routeTo(this.state, this.map, PLAYER_ID, tid)
    return { route, need: troopsNeeded(this.state, tid, route?.sea ?? false) }
  }

  invade(tid: number): ActionResult {
    const r = invade(this.state, this.map, PLAYER_ID, tid, this.commit())
    if (!r.ok) this.say(r.reason, 'bad')
    else this.notify()
    return r
  }

  retreat(id: number) { retreat(this.state, id); this.notify() }

  buildCity(tid: number) { const r = buildCity(this.state, PLAYER_ID, tid); if (!r.ok) this.say(r.reason, 'bad'); this.notify() }
  buildFort(tid: number) { const r = buildFort(this.state, PLAYER_ID, tid); if (!r.ok) this.say(r.reason, 'bad'); this.notify() }
}
