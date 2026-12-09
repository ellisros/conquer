import type { Scene } from '../render/pixelView'
import { B } from '../sim/balance'
import { buildingAt, canPlace, demolish, placeBuilding } from '../sim/buildings'
import { retreat, startAttack, type ActionResult } from '../sim/attacks'
import { PLAYER_ID, createGame } from '../sim/state'
import { step } from '../sim/step'
import type { Building, BuildingType, GameState, MatchConfig } from '../sim/types'
import type { World } from '../world/types'
import { writeSave } from './saves'

export const SPEEDS = [1, 2, 4, 8]
type Tone = 'bad' | 'good' | 'info'

/** Owns the running match: fixed-step simulation, player actions and UI selection. Implements Scene for the renderer. */
export class Game implements Scene {
  paused = false
  speed: number
  troopPct = 50
  playerId = PLAYER_ID
  selectedBuilding = -1
  selEmpire = -1
  selPixel: { x: number; y: number } | null = null
  hover: { x: number; y: number } | null = null
  placing: { type: BuildingType; x: number; y: number; ok: boolean } | null = null
  /** bumps whenever React should re-render */
  version = 0
  toast: { id: number; text: string; tone: Tone } | null = null
  private toastId = 0
  private listeners = new Set<() => void>()
  private acc = 0
  private lastNotify = 0
  private lastSave = 0
  private lastSeq: number

  constructor(public world: World, public state: GameState) {
    this.speed = state.config.speed
    this.lastSeq = state.nextSeq
  }

  static create(world: World, config: MatchConfig): Game {
    return new Game(world, createGame(world, config))
  }

  get player() { return this.state.empires[PLAYER_ID] }
  get highlightEmpire() { return this.selEmpire }
  get focus() { return this.selPixel }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getVersion = () => this.version
  notify() { this.version++; this.listeners.forEach((f) => f()) }

  /** Advance by real elapsed seconds. */
  update(dt: number, nowMs: number) {
    if (!this.paused && !this.state.over) {
      this.acc = Math.min(this.acc + dt * this.speed, 30)
      let n = 0
      while (this.acc >= B.STEP && n++ < 400) { step(this.state, this.world); this.acc -= B.STEP }
      if (n >= 400) this.acc = 0
      this.scanEvents()
    }
    if (nowMs - this.lastNotify > 160) { this.lastNotify = nowMs; this.notify() }
    if (nowMs - this.lastSave > 30000 && !this.state.over) { this.lastSave = nowMs; writeSave(this.state) }
  }

  save() { return writeSave(this.state) }

  private scanEvents() {
    const nm = (id: number) => (id < 0 ? 'Unclaimed land' : id === PLAYER_ID ? 'you' : this.state.empires[id].name)
    for (const e of this.state.events) {
      if (e.seq < this.lastSeq) continue
      if (e.kind === 'attack' && e.b === PLAYER_ID) this.say(`${nm(e.a)} is attacking you!`, 'bad')
      else if (e.kind === 'attackEnd' && e.a === PLAYER_ID) this.say(e.n ? `Attack on ${nm(e.b)} stopped: no more reachable land` : `Attack on ${nm(e.b)} ran out of troops`, 'info')
      else if (e.kind === 'eliminated' && e.a !== PLAYER_ID) this.say(`${nm(e.a)} has been destroyed`, 'info')
      else if (e.kind === 'trade' && (e.a === PLAYER_ID || e.b === PLAYER_ID)) this.say(`Trade ship docked: +${e.a === PLAYER_ID ? e.n : Math.round(e.n * B.TRADE_PARTNER_SHARE)} gold`, 'good')
    }
    this.lastSeq = this.state.nextSeq
  }

  say(text: string, tone: Tone = 'info') {
    this.toast = { id: ++this.toastId, text, tone }
    this.notify()
  }

  setSpeed(s: number) { this.speed = s; this.paused = false; this.notify() }
  setPaused(p: boolean) { this.paused = p; this.notify() }
  setTroopPct(p: number) { this.troopPct = p; this.notify() }
  commit() { return this.player.troops * (this.troopPct / 100) }

  // ---- selection -----------------------------------------------------------

  ownerAt(x: number, y: number) { return this.state.owner[y * this.world.w + x] - 1 }
  isLand(x: number, y: number) { return this.world.land[y * this.world.w + x] === 1 }

  /** Is there an active attack fighting near this pixel? */
  contested(x: number, y: number, owner: number) {
    return this.state.attacks.some((a) => a.lx >= 0 && (a.attacker === owner || a.target === owner) && (a.lx - x) ** 2 + (a.ly - y) ** 2 < 30 * 30)
  }

  select(x: number, y: number, pixelSlack = 3) {
    if (x < 0) { this.clearSelection(); return }
    const b = buildingAt(this.state, x, y, pixelSlack)
    this.selPixel = { x, y }
    this.selectedBuilding = b ? b.id : -1
    this.selEmpire = b ? b.owner : this.ownerAt(x, y)
    this.notify()
  }

  clearSelection() {
    this.selPixel = null; this.selectedBuilding = -1; this.selEmpire = -1
    this.notify()
  }

  get selected(): Building | null { return this.state.buildings.find((b) => b.id === this.selectedBuilding) ?? null }

  // ---- actions -------------------------------------------------------------

  /** Attack whoever owns the pixel (or expand into unclaimed land), pushing the front toward it. */
  attackAt(x: number, y: number): ActionResult {
    if (!this.isLand(x, y)) return this.fail('Pick land to attack')
    const target = this.ownerAt(x, y)
    if (target === PLAYER_ID) return this.fail('That is your own land')
    return this.attack(target, x, y)
  }

  attack(target: number, x = -1, y = -1): ActionResult {
    const r = startAttack(this.state, this.world, PLAYER_ID, target, this.commit(), x, y)
    if (!r.ok) this.fail(r.reason)
    else this.notify()
    return r
  }

  retreat(id: number) { retreat(this.state, id); this.notify() }

  private fail(reason: string): ActionResult { this.say(reason, 'bad'); return { ok: false, reason } }

  startPlacing(type: BuildingType) {
    if (this.placing?.type === type) { this.placing = null; this.notify(); return }
    this.placing = { type, x: -1, y: -1, ok: false }
    this.notify()
  }

  cancelPlacing() { if (this.placing) { this.placing = null; this.notify() } }

  /** Move the placement ghost; checks validity (excluding cost, shown on the button). */
  aim(x: number, y: number) {
    const p = this.placing
    if (!p) return
    p.x = x; p.y = y
    p.ok = x >= 0 && canPlace(this.state, this.world, PLAYER_ID, p.type, x, y).ok
  }

  tryPlace(x: number, y: number, keep = false): ActionResult {
    const p = this.placing
    if (!p) return { ok: false, reason: 'Nothing to place' }
    const r = placeBuilding(this.state, this.world, PLAYER_ID, p.type, x, y)
    if (!r.ok) return this.fail(r.reason)
    if (!keep) this.placing = null
    this.notify()
    return r
  }

  demolish(id: number) {
    const r = demolish(this.state, PLAYER_ID, id)
    if (!r.ok) this.fail(r.reason)
    else { this.selectedBuilding = -1; this.notify() }
  }
}
