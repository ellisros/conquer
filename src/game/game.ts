import { sound } from '../audio/sound'
import { MAP_MODES, type MapMode, type Scene } from '../render/pixelView'
import { hire, hireOffer } from '../sim/army'
import { AI, B, PERSONA, RANKS, WEAPON_INFO } from '../sim/balance'
import { boatLimit, launchBoat, ownMasses } from '../sim/boats'
import { buildingAt, canPlace, demolish, placeBuilding, upgradeBuilding, upgradeCost } from '../sim/buildings'
import { HAPPENINGS, KINGSLAYER_KILLS, OPS, TECHS } from '../sim/content'
import { acceptOffer, allyWill, atPeace, breakPact, callAllies, declineOffer, demandTribute, gift, pactWith, peaceWill, proposeAlliance, proposePeace } from '../sim/diplomacy'
import { modeOf } from '../sim/modes'
import { fxLines } from '../sim/mods'
import { runOp, startResearch, togglePolicy } from '../sim/nation'
import { retreat, startAttack, type ActionResult } from '../sim/attacks'
import { PLAYER_ID, createGame, needsSpawn, spawnPlayer } from '../sim/state'
import { step } from '../sim/step'
import { launchMissile, siloWait } from '../sim/missiles'
import { MAX_LEVEL, WEAPONS, type Auto, type Building, type BuildingType, type GameState, type MatchConfig, type Weapon } from '../sim/types'
import type { World } from '../world/types'
import { fmt } from '../ui/format'
import { addCareer, career, due, markWon, unlock, wonList } from './achievements'
import { display } from './display'
import { writeSave } from './saves'

export const SPEEDS = [1, 2, 4, 8]
export type Tone = 'bad' | 'good' | 'info' | 'gold'

/** A big centre-top announcement; `x`/`y` lets the player jump to where it happened. */
export interface Banner { id: number; title: string; sub: string; tone: Tone; icon: string; x?: number; y?: number }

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
  aiming: { weapon: Weapon; x: number; y: number } | null = null
  mapMode: MapMode = 'countries'
  /** bumps whenever React should re-render */
  version = 0
  toast: { id: number; text: string; tone: Tone } | null = null
  /** recent world events, newest first */
  feed: { id: number; text: string; tone: Tone; t: number; x?: number; y?: number }[] = []
  /** queue of announcements, the head is on screen */
  banners: (Banner & { at: number })[] = []
  /** before the clock starts the player picks a starting spot */
  spawning: boolean
  /** set by the screen: opens a tab of the nation panel */
  onPanel: ((tab: 'spies' | 'research' | 'policies' | 'ministers' | 'nation') => void) | null = null
  /** set by the view so banners and the feed can move the camera */
  onFly: ((x: number, y: number) => void) | null = null
  private toastId = 0
  private listeners = new Set<() => void>()
  private acc = 0
  private lastNotify = 0
  private lastSave = 0
  private lastSeq: number
  private lastPx = 0
  /** per-match achievement counters (shortcut: not saved, so a loaded game restarts them) */
  tally: Record<string, number> = {}
  private foes = new Set<number>()
  private giants = new Set<number>()
  private killTimes: number[] = []
  private lastAch = 0
  private lastTimeCall = 0

  constructor(public world: World, public state: GameState) {
    this.speed = state.config.speed
    this.spawning = needsSpawn(state)
    this.lastSeq = state.nextSeq
    this.lastPx = this.player.pixels
  }

  static create(world: World, config: MatchConfig): Game {
    return new Game(world, createGame(world, config))
  }

  get player() { return this.state.empires[PLAYER_ID] }
  get highlightEmpire() { return this.selEmpire }
  get focus() { return this.selPixel }
  get rankName() { return RANKS[this.player.rank].name }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getVersion = () => this.version
  notify() { this.version++; this.listeners.forEach((f) => f()) }

  /** Advance by real elapsed seconds. */
  update(dt: number, nowMs: number) {
    if (!this.paused && !this.state.over && !this.spawning) {
      this.acc = Math.min(this.acc + dt * this.speed, 30)
      let n = 0
      while (this.acc >= B.STEP && n++ < 400) { step(this.state, this.world); this.acc -= B.STEP }
      if (n >= 400) this.acc = 0
      this.scanEvents()
      const limit = modeOf(this.state).limit
      if (limit) for (const left of [60, 10]) if (this.state.time >= limit - left && this.lastTimeCall < limit - left) { this.lastTimeCall = limit - left; this.announce({ title: `${left} seconds left`, sub: modeOf(this.state).name, tone: 'info', icon: '⏱' }) }
      // Soft capture ticks while the player's land grows; pitch rises with the pace.
      const gain = this.player.pixels - this.lastPx
      if (gain > 0) sound.play('capture', Math.min(1, gain / (150 * this.speed)))
      this.lastPx = this.player.pixels
    }
    // Banners stay ~3.2 s each (real time), queued.
    const head = this.banners[0]
    if (head && nowMs - head.at > 3200) { this.banners.shift(); if (this.banners[0]) this.banners[0].at = nowMs; this.notify() }
    if (nowMs - this.lastNotify > 250) { this.lastNotify = nowMs; this.notify() }
    if (!this.spawning && nowMs - this.lastAch > 1000) { this.lastAch = nowMs; this.pollAchievements() }
    if (nowMs - this.lastSave > 30000 && !this.state.over) { this.lastSave = nowMs; writeSave(this.state) }
  }

  save() { return writeSave(this.state) }

  private scanEvents() {
    const s = this.state
    const me = PLAYER_ID
    const nm = (id: number) => (id < 0 ? 'unclaimed land' : id === me ? 'You' : s.empires[id].name)
    for (const e of s.events) {
      if (e.seq < this.lastSeq) continue
      const at = e.x !== undefined && e.x >= 0 ? { x: e.x, y: e.y! } : {}
      switch (e.kind) {
        case 'attack':
          if (e.a === me) { this.bump('attacks'); if (e.b >= 0) { this.foes.add(e.b); this.tally.foes = this.foes.size; if (s.empires[e.b].pixels > this.player.pixels) this.giants.add(e.b) } }
          if (e.b === me) this.tally.hitBy = 1
          if (e.b === me) { sound.play('alert'); this.say(`${nm(e.a)} is attacking you!`, 'bad'); this.log(`${nm(e.a)} attacked you`, 'bad') }
          else if (e.a === me && e.b >= 0) this.log(`You declared war on ${nm(e.b)}`, 'info')
          break
        case 'attackEnd':
          if (e.a === me && e.n) this.log(`Front with ${nm(e.b)} closed: nothing left to take`, 'info')
          else if (e.a === me && e.b >= 0) this.log(`Attack on ${nm(e.b)} ran out of troops`, 'info')
          else if (e.b === me && !e.n) { this.bump('held'); this.log(`You held off ${nm(e.a)}`, 'good'); sound.play('select') }
          break
        case 'eliminated':
          if (e.a === me) { sound.play('defeat'); break }
          if (e.b === me) {
            addCareer('kills')
            this.killTimes = [...this.killTimes.filter((k) => s.time - k <= 60), s.time]
            this.tally.killBurst = Math.max(this.tally.killBurst ?? 0, this.killTimes.length)
            if (this.giants.has(e.a)) this.tally.giantKill = 1
            sound.play('conquer')
            this.announce({ title: `${s.empires[e.a].name} has fallen`, sub: 'Their treasury is yours', tone: 'good', icon: '⚔', ...at })
            this.achieve('first-blood')
            if (this.player.kills >= 10) this.achieve('warlord')
          }
          this.log(e.b >= 0 ? `${nm(e.b)} destroyed ${nm(e.a)}` : `${nm(e.a)} collapsed`, e.b === me ? 'good' : 'info', at)
          break
        case 'built':
          if (e.a === me) this.bump('built')
          break
        case 'loot':
          if (e.a === me && e.n > 0) { sound.play('coin'); this.log(`Looted ${fmt(e.n)} gold from ${nm(e.b)}`, 'gold') }
          break
        case 'annex':
          if (e.a === me && e.n >= 30) {
            sound.play('annex')
            this.log(e.b >= 0 ? `Encircled and annexed ${fmt(e.n)} px of ${nm(e.b)}` : `Absorbed ${fmt(e.n)} px of enclosed land`, 'good', at)
            if (e.n >= 200) this.achieve('encircle')
          } else if (e.b === me && e.n >= 30) { sound.play('alert'); this.log(`${nm(e.a)} cut off ${fmt(e.n)} px of your land`, 'bad', at) }
          break
        case 'boat':
          if (e.a === me) sound.play('boat')
          else if (e.b === me) { sound.play('alert'); this.say(`${nm(e.a)} is sending ${fmt(e.n)} troops by sea!`, 'bad'); this.log(`Boat from ${nm(e.a)} heading your way`, 'bad') }
          break
        case 'landed':
          if (e.a === me) { sound.play('land'); this.log(e.b >= 0 ? `Troops landed on ${nm(e.b)}'s coast` : 'Troops landed on a new shore', 'good', at); if (this.player.landings) this.achieve('admiral') }
          else if (e.b === me) { sound.play('alert'); this.log(`${nm(e.a)} landed ${fmt(e.n)} troops on your coast`, 'bad', at) }
          break
        case 'goal':
          if (e.a === me) {
            this.bump('goals')
            sound.play('goal')
            this.announce({ title: 'Objective complete', sub: `+${fmt(e.n)} gold`, tone: 'gold', icon: '✓' })
          }
          break
        case 'rank':
          if (e.a === me) {
            sound.play('rank')
            const r = RANKS[e.n]
            this.announce({ title: `Rank up: ${r.name}`, sub: `${Math.round(r.share * 1000) / 10}% of the world · +${fmt(r.reward)} gold`, tone: 'gold', icon: '★' })
            if (e.n >= 3) this.achieve('empire')
          }
          break
        case 'pact':
          if (e.a === me || e.b === me) {
            this.bump('pacts')
            sound.play('goal')
            const other = e.a === me ? e.b : e.a
            this.announce({ title: `Peace with ${nm(other)}`, sub: `No attacks either way for ${e.n} s`, tone: 'good', icon: '🤝' })
          }
          break
        case 'pactEnd':
          if (e.a === me || e.b === me) { sound.play('alert'); this.log(`Treaty with ${nm(e.a === me ? e.b : e.a)} has expired`, 'bad') }
          break
        case 'offer':
          if (e.b === me) sound.play('select')
          break
        case 'launch': {
          const wn = WEAPON_INFO[WEAPONS[e.n]].name
          if (e.a === me) { sound.play('launch'); this.bump(['strikes', 'atoms', 'hydrogens'][e.n] ?? WEAPONS[e.n]); addCareer('launches') }
          else if (e.b === me) {
            sound.play('siren')
            if (display.pauseOnMissile) this.paused = true
            this.announce({ title: `Incoming ${wn.toLowerCase()}!`, sub: `Launched by ${nm(e.a)}${WEAPON_INFO[WEAPONS[e.n]].hit ? ' · air defence can stop it' : ' · nothing can stop it'}`, tone: 'bad', icon: '☢', x: e.x, y: e.y })
          } else if (WEAPON_INFO[WEAPONS[e.n]].size === 2) this.log(`${nm(e.a)} launched a ${wn} at ${e.b >= 0 ? nm(e.b) : 'open land'}`, 'info', { x: e.x!, y: e.y! })
          break
        }
        case 'intercept':
          if (e.a === me) { this.log(`Air defence shot down ${nm(e.b)}'s ${WEAPON_INFO[WEAPONS[e.n]].name.toLowerCase()}`, 'good'); if (this.player.intercepts >= 5) this.achieve('shield') }
          else if (e.b === me) this.log(`Your ${WEAPON_INFO[WEAPONS[e.n]].name.toLowerCase()} was shot down by ${nm(e.a)}`, 'bad')
          break
        case 'blast':
          if (e.b === me && e.n > 0) this.bump('bombed')
          if (e.a === me) {
            this.bump('burned', e.n); this.tally.bestBlast = Math.max(this.tally.bestBlast ?? 0, e.n)
            if (e.b >= 0 && e.b !== me) this.log(`Direct hit on ${nm(e.b)}${e.n ? ` · ${fmt(e.n)} px burned` : ''}`, 'good', { x: e.x!, y: e.y! })
            if (e.n > 2500) this.achieve('nuke')
          } else if (e.b === me) this.log(`${nm(e.a)}'s missile hit your land${e.n ? ` · ${fmt(e.n)} px burned` : ''}`, 'bad', { x: e.x!, y: e.y! })
          break
        case 'betrayal':
          if (e.a === me) this.bump('betrayals')
          if (e.b === me) {
            this.bump('betrayed')
            sound.play('alert')
            this.announce({ title: `${nm(e.a)} broke the treaty!`, sub: 'Their army is coming', tone: 'bad', icon: '⚠' })
          } else if (e.a !== me) this.log(`${nm(e.a)} betrayed ${nm(e.b)}`, 'info')
          break
        case 'trade':
          if (e.a === me || e.b === me) { sound.play('coin'); if (this.player.tradeGold >= 5000) this.achieve('tycoon') }
          break
        case 'tech':
          if (e.a === me) {
            sound.play('goal'); addCareer('techs')
            const t = TECHS[e.n]
            this.announce({ title: `Researched: ${t.name}`, sub: fxLines(t.fx).map((l) => l.text).join(' · '), tone: 'gold', icon: '⚗' })
          }
          break
        case 'happening': {
          const h = HAPPENINGS[e.n]
          const who = e.a === me ? 'you' : e.a >= 0 ? nm(e.a) : h.who === 'all' ? 'the whole world' : { coastal: 'coastal countries', weak: 'the smallest countries', warring: 'countries at war', peaceful: 'countries at peace', leader: 'the leader', one: 'someone' }[h.who]
          if (e.b === 0) {
            this.bump('events'); sound.play(h.good ? 'goal' : 'alert')
            this.announce({ title: h.name, sub: `${h.text} Affects ${who}.`, tone: h.good ? 'good' : 'bad', icon: h.good ? '☀' : '⚡', ...at })
          }
          this.log(`${h.name}: ${who}`, e.b < 0 ? 'info' : h.good ? 'good' : 'bad', at)
          break
        }
        case 'spy':
          if (e.a === me) { sound.play('select'); this.bump('ops'); this.bump(`op-${OPS[e.n].id}`); this.log(`${OPS[e.n].name}: success against ${nm(e.b)}`, 'good') }
          else if (e.b === me) { sound.play('alert'); this.bump('spiedOn'); this.log(`Foreign agents struck: ${OPS[e.n].name.toLowerCase()}`, 'bad') }
          break
        case 'spied':
          if (e.a === me) { this.bump('opsFailed'); this.log(`Your agents were caught in ${nm(e.b)}`, 'bad') }
          else if (e.b === me) { this.bump('caught'); this.log(`You caught spies from ${nm(e.a)}`, 'good') }
          break
        case 'ally':
          if (e.a === me || e.b === me) {
            this.bump('allies'); sound.play('rank')
            this.announce({ title: `Alliance with ${nm(e.a === me ? e.b : e.a)}`, sub: 'They will march when you are attacked', tone: 'good', icon: '🤝' })
          }
          break
        case 'upgrade':
          if (e.a === me) this.bump('upgrades')
          break
        case 'aid':
          if (e.a === me) this.bump('gifts')
          break
        case 'victory':
          if (e.a === me) {
            addCareer('wins')
            markWon([`mode:${s.config.mode ?? 'classic'}`, `map:${s.config.worldId}`, ...(s.config.scenario ? [s.config.scenario] : []), ...(s.config.trait ? [`trait:${s.config.trait}`] : [])])
            sound.play('victory')
            this.achieve('conqueror')
            if (s.time < 900) this.achieve('blitz')
            if (s.config.difficulty === 'hard' || s.config.difficulty === 'expert') this.achieve('hard')
            if (s.config.difficulty === 'expert') this.achieve('expert')
          } else if (this.player.alive) sound.play('defeat')
          break
      }
    }
    this.lastSeq = s.nextSeq
  }

  private bump(k: string, n = 1) { this.tally[k] = (this.tally[k] ?? 0) + n }

  /** Track running highs/lows, then unlock every polled achievement now met. */
  private pollAchievements() {
    const s = this.state, e = this.player, t = this.tally
    if (e.alive) {
      if (s.time > 60) t.low = Math.min(t.low || Infinity, e.pixels)
      t.peakGold = Math.max(t.peakGold ?? 0, e.gold)
      t.peakPx = Math.max(t.peakPx ?? 0, e.pixels)
      if (t.peakPx >= 1000 && e.pixels < t.peakPx / 2) t.halved = 1
    }
    const got = due({ e, s, land: this.world.landCount, t, career: career(), won: wonList(), speed: this.speed, troopPct: this.troopPct })
    for (const a of got.slice(0, 2)) this.achieve(a.id)
    for (const a of got.slice(2)) unlock(a.id)
    if (got.length > 2) this.announce({ title: `+${got.length - 2} more achievements`, sub: got.slice(2, 5).map((a) => a.name).join(' · '), tone: 'gold', icon: '🏆' })
  }

  private achieve(id: string) {
    const a = unlock(id)
    if (a) this.announce({ title: `Achievement: ${a.name}`, sub: a.text, tone: 'gold', icon: '🏆' })
  }

  private announce(b: Omit<Banner, 'id'>) {
    this.banners.push({ ...b, id: ++this.toastId, at: performance.now() })
    if (this.banners.length > 4) this.banners.splice(1, 1)
    this.notify()
  }

  private log(text: string, tone: Tone, at: { x?: number; y?: number } = {}) {
    this.feed.unshift({ id: ++this.toastId, text, tone, t: this.state.time, ...at })
    if (this.feed.length > 6) this.feed.pop()
  }

  /** Spawn phase: place (or move) the starting disc. */
  spawnAt(x: number, y: number): boolean {
    if (!this.spawning) return false
    const ok = x >= 0 && spawnPlayer(this.state, this.world, x, y)
    if (!ok) this.fail(x >= 0 && this.isLand(x, y) ? 'Somebody already lives there' : 'Pick a spot on land')
    else sound.play('spawn')
    this.lastPx = this.player.pixels
    this.notify()
    return ok
  }

  begin() {
    if (!this.spawning || !this.player.pixels) return
    this.spawning = false
    this.paused = false
    this.lastPx = this.player.pixels
    addCareer('matches')
    sound.startMusic()
    const m = modeOf(this.state)
    if (m.id !== 'classic') this.announce({ title: m.name, sub: m.id === 'kingslayer' ? `First to destroy ${KINGSLAYER_KILLS} countries wins` : m.text, tone: 'info', icon: '⚑' })
    this.say(`Expand! Click unclaimed land beside you. Rivals leave you alone for ${AI[this.state.config.difficulty].peace} s.`, 'good')
  }

  say(text: string, tone: Tone = 'info') {
    this.toast = { id: ++this.toastId, text, tone }
    this.notify()
  }

  setSpeed(s: number) { this.speed = s; this.paused = false; this.notify() }
  setPaused(p: boolean) { this.paused = p; this.notify() }
  setTroopPct(p: number) { this.troopPct = p; this.notify() }
  /** Share of the population kept under arms (the rest work and pay taxes). */
  setArmyShare(v: number) { this.player.armyShare = Math.max(0.1, Math.min(0.7, v)); this.notify() }
  commit() { return this.player.troops * (this.troopPct / 100) }

  get hireOffer() { return hireOffer(this.player) }
  hire() {
    const o = hireOffer(this.player)
    const r = hire(this.state, PLAYER_ID)
    if (!r.ok) return this.fail(r.reason)
    sound.play('hire')
    this.bump('hires'); this.bump('hiredTroops', o.troops)
    this.say(`Hired ${fmt(o.troops)} troops for ${fmt(o.cost)} gold`, 'good')
    return r
  }

  // ---- diplomacy -----------------------------------------------------------

  pactWith(id: number) { return pactWith(this.state, PLAYER_ID, id) }
  atPeace(id: number) { return atPeace(this.state, PLAYER_ID, id) }
  /** rough odds shown to the player before asking */
  peaceOdds(id: number) { return peaceWill(this.state, PLAYER_ID, id) }
  get offer() { return this.state.offers.find((o) => o.to === PLAYER_ID) ?? null }

  proposePeace(id: number) {
    const r = proposePeace(this.state, PLAYER_ID, id)
    if (!r.ok) return this.fail(r.reason)
    if (!r.accepted) { sound.play('error'); this.say(`${this.state.empires[id].name} refused peace`, 'bad') }
    this.notify()
    return r
  }

  /** Tear up a treaty and attack at once (the only way to hit a treaty partner). */
  betray(id: number, x = -1, y = -1) {
    breakPact(this.state, PLAYER_ID, id)
    this.say(`You broke the treaty with ${this.state.empires[id].name}`, 'bad')
    return x >= 0 ? this.attackAt(x, y) : this.attack(id)
  }

  answerOffer(yes: boolean) {
    const o = this.offer
    if (!o) return
    if (yes) { const r = acceptOffer(this.state, o.from, o.to); if (!r.ok) this.fail(r.reason); else this.bump('accepted') }
    else { declineOffer(this.state, o.from, o.to); this.bump('declined') }
    this.notify()
  }

  // ---- nation --------------------------------------------------------------

  /** Runs a player order from the simulation and reports why it failed, if it did. */
  private order(r: ActionResult, good?: string, sfx: Parameters<typeof sound.play>[0] = 'select') {
    if (!r.ok) return this.fail(r.reason)
    sound.play(sfx)
    if (good) this.say(good, 'good')
    this.notify()
    return r
  }

  research(id: string) { return this.order(startResearch(this.state, PLAYER_ID, id), undefined, 'hire') }
  policy(id: string) { const r = this.order(togglePolicy(this.state, PLAYER_ID, id), undefined, 'build'); if (r.ok) this.bump('policies'); return r }
  toggleAuto(k: keyof Auto) { const a = this.player.auto; a[k] = !a[k]; if (a[k]) this.tally.autopilot = Object.values(a).every(Boolean) ? 1 : this.tally.autopilot; sound.play('click'); this.notify() }

  spy(target: number, op: string) {
    const r = runOp(this.state, this.world, PLAYER_ID, target, op)
    if (!r.ok) return this.fail(r.reason)
    if (r.success) this.say(`${OPS.find((o) => o.id === op)!.name}: it worked`, 'good')
    else { sound.play('error'); this.say('Your agents were caught. They will remember this.', 'bad') }
    this.notify()
    return r
  }

  upgrade(id: number) { return this.order(upgradeBuilding(this.state, PLAYER_ID, id), undefined, 'build') }
  upgradeCost(b: Building) { return upgradeCost(this.state, b) }

  /** Cheapest-first upgrades of everything of one type, as far as the gold goes. */
  upgradeAll(type: BuildingType) {
    let n = 0
    for (;;) {
      const b = this.state.byType[type].filter((x) => x.owner === PLAYER_ID && x.level < MAX_LEVEL).sort((x, y) => x.level - y.level)[0]
      if (!b || !upgradeBuilding(this.state, PLAYER_ID, b.id).ok) break
      n++
    }
    return n ? this.order({ ok: true }, `Upgraded ${n} time${n > 1 ? 's' : ''}`, 'build') : this.fail('Not enough gold, or all at the highest level')
  }

  allyOdds(id: number) { return allyWill(this.state, PLAYER_ID, id) }
  proposeAlliance(id: number) {
    const r = proposeAlliance(this.state, PLAYER_ID, id)
    if (!r.ok) return this.fail(r.reason)
    if (!r.accepted) { sound.play('error'); this.say(`${this.state.empires[id].name} would rather stay neutral`, 'bad') }
    this.notify()
    return r
  }
  gift(id: number, kind: 'gold' | 'troops') { return this.order(gift(this.state, PLAYER_ID, id, kind, this.player[kind] * 0.2), `Gift sent to ${this.state.empires[id].name}`, 'coin') }
  demandTribute(id: number) {
    const r = demandTribute(this.state, PLAYER_ID, id)
    if (!r.ok) return this.fail(r.reason)
    if (r.paid) { this.bump('tribute', r.paid); sound.play('coin'); this.say(`They paid ${fmt(r.paid)} gold`, 'good') } else { sound.play('error'); this.say('They laughed at your demand', 'bad') }
    this.notify()
    return r
  }
  callAllies(target: number) {
    const n = callAllies(this.state, this.world, PLAYER_ID, target)
    if (!n) return this.fail('No ally borders them with troops to spare')
    this.bump('calls')
    return this.order({ ok: true }, `${n} all${n > 1 ? 'ies' : 'y'} marching`, 'attack')
  }
  toggleEmbargo(id: number) {
    const s = this.state
    s.embargo = s.embargo.includes(id) ? s.embargo.filter((x) => x !== id) : [...s.embargo, id]
    if (s.embargo.includes(id)) { s.empires[id].opinion = Math.max(-100, s.empires[id].opinion - 15); this.bump('embargoes') }
    this.notify()
  }

  // ---- map modes -------------------------------------------------------------

  setMapMode(m: MapMode) { this.mapMode = m; this.notify() }
  cycleMapMode() { this.setMapMode(MAP_MODES[(MAP_MODES.indexOf(this.mapMode) + 1) % MAP_MODES.length]); this.bump('mapModes') }

  /** Colours for the current map mode (null = the country's own colour). */
  tint = (id: number): [number, number, number] | null => {
    const s = this.state, e = s.empires[id], me = this.player
    const ramp = (v: number): [number, number, number] => { const t = Math.max(0, Math.min(1, v)); return t < 0.5 ? [60 + t * 340, 170 + t * 60, 120 - t * 100] : [230, 200 - (t - 0.5) * 270, 70 - (t - 0.5) * 20] }
    switch (this.mapMode) {
      case 'relations': {
        if (id === PLAYER_ID) return [91, 77, 255]
        const p = pactWith(s, PLAYER_ID, id)
        if (p) return p.ally ? [80, 230, 220] : [61, 200, 130]
        if (s.attacks.some((a) => (a.attacker === id && a.target === PLAYER_ID) || (a.attacker === PLAYER_ID && a.target === id))) return [229, 50, 50]
        return e.opinion < -15 ? [214, 122, 62] : e.opinion > 15 ? [150, 200, 120] : [120, 125, 140]
      }
      case 'strength': return id === PLAYER_ID ? [91, 77, 255] : ramp(((e.troops + e.away) / Math.max(1, me.troops + me.away)) / 2)
      case 'wealth': { const top = Math.max(...s.empires.map((x) => x.income)); return ramp(1 - Math.sqrt(e.income / Math.max(1, top))) }
      case 'science': { const top = Math.max(1, ...s.empires.map((x) => x.techs.length)); const t = e.techs.length / top; return [50 + t * 60, 70 + t * 140, 110 + t * 145] }
      case 'traits': { let h = 0; for (const c of e.trait) h = (h * 31 + c.charCodeAt(0)) >>> 0; return [70 + (h % 170), 70 + ((h >> 8) % 170), 70 + ((h >> 16) % 170)] }
      default: return null
    }
  }

  get boatsOut() { return this.state.boats.filter((b) => b.owner === PLAYER_ID).length }
  get boatCap() { return boatLimit(this.state, PLAYER_ID) }

  // ---- selection -----------------------------------------------------------

  ownerAt(x: number, y: number) { return this.state.owner[y * this.world.w + x] - 1 }
  isLand(x: number, y: number) { return this.world.land[y * this.world.w + x] === 1 }

  /** Is there an active attack fighting near this pixel? */
  contested(x: number, y: number, owner: number) {
    return this.state.attacks.some((a) => a.lx >= 0 && (a.attacker === owner || a.target === owner) && (a.lx - x) ** 2 + (a.ly - y) ** 2 < (a.lr + 15) ** 2)
  }

  /** Would a click here go by sea (target on a landmass we don't touch)? */
  overseas(x: number, y: number) {
    return !ownMasses(this.state, this.world, PLAYER_ID).has(this.world.mass[y * this.world.w + x])
  }

  peaceWith = (id: number) => atPeace(this.state, PLAYER_ID, id)

  persona(id: number) { return PERSONA[this.state.empires[id].persona] }

  select(x: number, y: number, pixelSlack = 3) {
    if (x < 0) { this.clearSelection(); return }
    const b = buildingAt(this.state, x, y, pixelSlack)
    this.selPixel = { x, y }
    this.selectedBuilding = b ? b.id : -1
    this.selEmpire = b ? b.owner : this.ownerAt(x, y)
    sound.play('click')
    this.notify()
  }

  clearSelection() {
    this.selPixel = null; this.selectedBuilding = -1; this.selEmpire = -1
    this.notify()
  }

  get selected(): Building | null { return this.state.buildings.find((b) => b.id === this.selectedBuilding) ?? null }

  // ---- actions -------------------------------------------------------------

  /**
   * Attack whoever owns the pixel (or expand into unclaimed land), pushing the front toward it.
   * Land we can't walk to is invaded by boat instead.
   */
  attackAt(x: number, y: number): ActionResult {
    if (!this.isLand(x, y)) return this.fail('Pick land to attack')
    const target = this.ownerAt(x, y)
    if (target === PLAYER_ID) return this.fail('That is your own land')
    if (this.overseas(x, y)) return this.sail(x, y)
    const reinforcing = this.state.attacks.some((a) => a.attacker === PLAYER_ID && a.target === target)
    const r = startAttack(this.state, this.world, PLAYER_ID, target, this.commit(), x, y)
    if (!r.ok && r.reason.startsWith('No border')) return this.sail(x, y)
    if (!r.ok) return this.fail(r.reason)
    if (reinforcing) this.bump('reinforce')
    if (this.troopPct >= 100) this.tally.fullSend = 1
    sound.play('attack')
    this.notify()
    return r
  }

  private sail(x: number, y: number): ActionResult {
    const r = launchBoat(this.state, this.world, PLAYER_ID, x, y, this.commit())
    if (!r.ok) return this.fail(r.reason)
    this.say(`Boat away: ${fmt(this.state.boats[this.state.boats.length - 1].troops)} troops`, 'info')
    return r
  }

  attack(target: number, x = -1, y = -1): ActionResult {
    const r = startAttack(this.state, this.world, PLAYER_ID, target, this.commit(), x, y)
    if (!r.ok) this.fail(r.reason)
    else { sound.play('attack'); this.notify() }
    return r
  }

  retreat(id: number) { retreat(this.state, id); this.notify() }
  retreatAll() {
    const mine = this.state.attacks.filter((a) => a.attacker === PLAYER_ID)
    if (!mine.length) return this.fail('No armies are out')
    for (const a of mine) retreat(this.state, a.id)
    return this.order({ ok: true }, 'All armies are coming home')
  }
  /** Push into free land everywhere it touches you. */
  expand() { return this.attack(-1) }

  private fail(reason: string): ActionResult { sound.play('error'); this.say(reason, 'bad'); return { ok: false, reason } }

  /** Arm a weapon: the next map click launches it. Toggles off if already armed. */
  startAiming(weapon: Weapon) {
    if (this.aiming?.weapon === weapon) { this.aiming = null; this.notify(); return }
    if (!this.player.counts.silo) { this.fail('Build a missile silo first (S)'); return }
    this.placing = null
    this.aiming = { weapon, x: this.hover?.x ?? -1, y: this.hover?.y ?? -1 }
    this.notify()
  }

  cancelAiming() { if (this.aiming) { this.aiming = null; this.notify() } }

  fire(x: number, y: number, keep = false): ActionResult {
    const a = this.aiming
    if (!a) return { ok: false, reason: 'No weapon armed' }
    const r = launchMissile(this.state, this.world, PLAYER_ID, a.weapon, x, y, this.commit())
    if (!r.ok) return this.fail(r.reason)
    if (!keep) this.aiming = null
    this.notify()
    return r
  }

  /** Seconds until a silo is ready (0 now, Infinity if none). */
  get siloWait() { return siloWait(this.state, PLAYER_ID) }

  startPlacing(type: BuildingType) {
    if (this.placing?.type === type) { this.placing = null; this.notify(); return }
    this.aiming = null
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
    sound.play('build')
    if (!keep) this.placing = null
    this.notify()
    return r
  }

  demolish(id: number) {
    const r = demolish(this.state, PLAYER_ID, id)
    if (!r.ok) this.fail(r.reason)
    else { sound.play('boom'); this.bump('demolished'); this.selectedBuilding = -1; this.notify() }
  }

  dispose() { sound.stopMusic() }
}
