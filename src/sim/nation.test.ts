import { describe, expect, it } from 'vitest'
import { prepareWorld } from '../world/world'
import { B, BUILDINGS, WEAPON_INFO } from './balance'
import { reindexBuildings, placeBuilding, upgradeBuilding } from './buildings'
import { HAPPENINGS, MODES, MUTATORS, OPS, POLICIES, SCENARIOS, TECHS, TRAITS, dailyConfig } from './content'
import { callAllies, demandTribute, gift, pactWith, proposeAlliance } from './diplomacy'
import { initGoals, stepGoals } from './goals'
import { happen } from './happenings'
import { launchMissile } from './missiles'
import { fxLines, sumMods } from './mods'
import { hasRule, policySlots, refreshMods, runOp, startResearch, togglePolicy } from './nation'
import { deserialize, serialize } from './save'
import { createGame } from './state'
import { step } from './step'
import { setOwner } from './territory'
import { BUILDING_TYPES, MAX_LEVEL, WEAPONS, type GameState, type MatchConfig } from './types'

const W = 300, H = 160
const world = prepareWorld('t', 'T', W, H, new Uint8Array(W * H).fill(1), () => 0)
const cfg = (o: Partial<MatchConfig> = {}): MatchConfig => ({ worldId: 't', seed: 3, startX: 40, startY: 80, playerName: 'You', aiCount: 1, difficulty: 'normal', speed: 1, ...o })

/** Two neutral countries side by side, no perks, AI asleep. */
function duel(o: Partial<MatchConfig> = {}): GameState {
  const s = createGame(world, cfg(o))
  s.buildings = []
  for (let p = 0; p < s.owner.length; p++) setOwner(s, world, p, p % W < 100 ? 1 : p % W < 200 ? 2 : 0)
  for (const e of s.empires) { e.policies = []; e.trait = e.isPlayer ? o.trait ?? '' : ''; e.gold = 1e6; e.pop = 60000; e.troops = 20000; e.thinkAt = Infinity }
  reindexBuildings(s)
  for (const e of s.empires) refreshMods(s, e)
  s.nextHappening = Infinity
  s.landCount = 1e9 // two countries in a tiny world would otherwise count as overextended giants
  for (const e of s.empires) refreshMods(s, e)
  return s
}
const run = (s: GameState, secs: number) => { for (let i = 0; i < secs * 10; i++) step(s, world) }

describe('content tables', () => {
  it('ids are unique, effects are real, scenarios point at real things', () => {
    for (const list of [TECHS, TRAITS, POLICIES, OPS, HAPPENINGS, MUTATORS, SCENARIOS, MODES]) expect(new Set(list.map((x) => x.id)).size).toBe(list.length)
    for (const x of [...TECHS, ...TRAITS, ...POLICIES]) expect(fxLines(x.fx).length).toBeGreaterThan(0)
    for (const m of MUTATORS) expect(!!m.fx || !!m.rule).toBe(true)
    for (const h of HAPPENINGS) expect(h.fx || h.gold || h.pop || h.troops || h.special).toBeTruthy()
    for (const sc of SCENARIOS) {
      if (sc.config.trait) expect(TRAITS.map((t) => t.id)).toContain(sc.config.trait)
      for (const m of sc.config.mutators ?? []) expect(MUTATORS.map((x) => x.id)).toContain(m)
    }
    const keys = [...BUILDING_TYPES.map((t) => BUILDINGS[t].key), ...WEAPONS.map((w) => WEAPON_INFO[w].key)].filter(Boolean)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('adds effects up and says whether each one helps', () => {
    const m = sumMods([{ fx: { tax: 0.1, cost: -0.1 } }, { fx: { tax: 0.2 }, n: 2 }])
    expect(m.tax).toBeCloseTo(1.5)
    expect(m.cost).toBeCloseTo(0.9)
    expect(fxLines({ cost: -0.1 })[0]).toEqual({ text: '−10% losses when attacking', good: true })
  })

  it('the daily challenge is the same all day and changes the next', () => {
    expect(dailyConfig('2026-12-30')).toEqual(dailyConfig('2026-12-30'))
    expect(dailyConfig('2026-12-30')).not.toEqual(dailyConfig('2026-12-31'))
  })
})

describe('research and policies', () => {
  it('needs gold, time and the previous tier; the effect applies when done', () => {
    const s = duel()
    const e = s.empires[0]
    const branch = TECHS.filter((t) => t.branch === 'Economy')
    expect(startResearch(s, 0, branch[1].id).ok).toBe(false)
    expect(startResearch(s, 0, branch[0].id).ok).toBe(true)
    expect(startResearch(s, 0, branch[0].id).ok).toBe(false) // one at a time
    expect(e.mods.tax).toBe(1)
    run(s, 21)
    expect(e.techs).toEqual([branch[0].id])
    expect(e.mods.tax).toBeCloseTo(1.08)
    expect(startResearch(s, 0, branch[1].id).ok).toBe(true)
  })

  it('policies fill limited slots and wait between votes', () => {
    const s = duel()
    expect(policySlots(s.empires[0])).toBe(1)
    expect(togglePolicy(s, 0, 'conscription').ok).toBe(true)
    expect(s.empires[0].mods.train).toBeCloseTo(1.3)
    expect(togglePolicy(s, 0, 'free-trade').ok).toBe(false)
    run(s, B.POLICY_WAIT + 1)
    expect(togglePolicy(s, 0, 'conscription').ok).toBe(true)
    expect(togglePolicy(s, 0, 'free-trade').ok).toBe(true)
  })
})

describe('buildings', () => {
  it('upgrades cost gold, strengthen the building and stop at the top level', () => {
    const s = duel()
    expect(placeBuilding(s, world, 0, 'city', 50, 80).ok).toBe(true)
    run(s, 1)
    const before = s.empires[0].maxPop, id = s.buildings[0].id
    for (let i = 1; i < MAX_LEVEL; i++) expect(upgradeBuilding(s, 0, id).ok).toBe(true)
    expect(upgradeBuilding(s, 0, id).ok).toBe(false)
    run(s, 1)
    expect(s.empires[0].maxPop).toBeGreaterThan(before + B.CITY_POP * 2)
  })

  it('every specialist building gives its bonus', () => {
    for (const t of BUILDING_TYPES) {
      const fx = BUILDINGS[t].fx
      if (!fx || t === 'shipyard') continue // shipyards need a coast
      const s = duel()
      const base = { ...s.empires[0].mods }
      expect(placeBuilding(s, world, 0, t, 50, 80).ok).toBe(true)
      run(s, 1)
      for (const k of Object.keys(fx) as (keyof typeof base)[]) expect(s.empires[0].mods[k]).toBeCloseTo(base[k] + fx[k]!)
    }
  })
})

describe('weapons', () => {
  const armed = (o: Partial<MatchConfig> = {}) => {
    const s = duel(o)
    placeBuilding(s, world, 0, 'silo', 50, 80)
    placeBuilding(s, world, 1, 'city', 150, 80)
    placeBuilding(s, world, 1, 'post', 150, 90)
    return s
  }
  it('each weapon does what its numbers say', () => {
    for (const w of WEAPONS) {
      const s = armed()
      s.empires[1].mods.growth = 0
      const px = s.empires[1].pixels, pop = s.empires[1].pop, info = WEAPON_INFO[w]
      expect(launchMissile(s, world, 0, w, 150, w === 'airdrop' ? 20 : 80, 2000).ok).toBe(true)
      let dark = false
      for (let i = 0; i < 80; i++) { step(s, world); s.empires[1].mods.growth = 0; if (s.buildings.some((b) => b.off > s.time)) dark = true }
      expect(s.missiles.length).toBe(0)
      const burns = info.burn > 0
      if (w !== 'airdrop') expect(s.empires[1].pixels < px).toBe(burns)
      if (w === 'airdrop') expect(s.empires[0].pixels).toBeGreaterThan(100 * H + 50)
      if (info.popKill && !info.split) expect(s.empires[1].pop).toBeLessThan(pop * 0.995)
      expect(dark).toBe(!!info.emp)
      const has = (t: string) => s.buildings.some((b) => b.type === t && b.owner === 1)
      if (info.buildings === 'all') expect(has('city')).toBe(false)
      if (info.buildings === 'military') { expect(has('city')).toBe(true); expect(has('post')).toBe(false) }
      if (info.buildings === 'none') expect(has('city') && has('post')).toBe(true)
    }
  })
  it('match rules ban weapons', () => {
    const s = armed({ mutators: ['conventional'] })
    expect(launchMissile(s, world, 0, 'atom', 150, 80).ok).toBe(false)
    expect(launchMissile(s, world, 0, 'strike', 150, 80).ok).toBe(true)
    expect(launchMissile(armed({ mutators: ['disarmed'] }), world, 0, 'strike', 150, 80).ok).toBe(false)
  })
})

describe('spies and diplomacy', () => {
  it('every operation runs, charges gold and changes the target when it succeeds', () => {
    for (const o of OPS) {
      let won = false
      for (let seed = 0; seed < 40 && !won; seed++) {
        const s = duel({ seed, aiCount: o.id === 'flag' ? 2 : 1 })
        if (o.id === 'flag') for (let p = 0; p < s.owner.length; p++) if (p % W >= 200) setOwner(s, world, p, 3)
        placeBuilding(s, world, 1, 'city', 150, 80)
        s.empires[1].techs = ['coinage']; refreshMods(s, s.empires[1])
        s.attacks.push({ id: 9999, attacker: 1, target: -1, troops: 1000, startTroops: 1000, captured: 0, fx: -1, fy: -1, acc: 0, lx: -1, ly: -1, lr: 0 })
        const snap = () => JSON.stringify([s.empires[1].gold, s.empires[1].pop, s.empires[1].troops, s.empires[1].buffs, s.attacks.map((a) => [a.attacker, a.target, a.troops]), s.buildings.map((b) => b.off), s.buildings.length, s.empires[0].techs])
        const before = snap(), gold = s.empires[0].gold
        const r = runOp(s, world, 0, 1, o.id)
        expect(r.ok, o.id).toBe(true)
        if (o.id !== 'steal') expect(s.empires[0].gold).toBeLessThan(gold)
        expect(runOp(s, world, 0, 1, o.id).ok).toBe(false) // on cooldown
        if (r.success) { won = true; expect(snap(), o.id).not.toBe(before) }
      }
      expect(won, o.id).toBe(true)
    }
  })

  it('gifts buy goodwill, goodwill buys an ally, allies march', () => {
    const s = duel({ aiCount: 2 })
    for (let p = 0; p < s.owner.length; p++) if (p % W >= 200) setOwner(s, world, p, 3)
    s.pacts.push({ a: 0, b: 1, until: s.time + 500 })
    expect(proposeAlliance(s, 0, 1).ok).toBe(false)
    for (let i = 0; i < 5; i++) gift(s, 0, 1, 'gold', 5000)
    expect(s.empires[1].opinion).toBeGreaterThan(B.ALLY_OPINION)
    for (let i = 0; i < 20 && !pactWith(s, 0, 1)!.ally; i++) { s.asks = []; proposeAlliance(s, 0, 1) }
    expect(pactWith(s, 0, 1)!.ally).toBe(true)
    expect(callAllies(s, world, 0, 2)).toBe(1)
    expect(s.attacks.some((a) => a.attacker === 1 && a.target === 2)).toBe(true)
  })

  it('only the frightened pay tribute', () => {
    const s = duel()
    s.empires[1].troops = 100
    expect(demandTribute(s, 0, 1).paid).toBeGreaterThan(0)
    const t = duel()
    t.empires[0].troops = 100
    expect(demandTribute(t, 0, 1).paid).toBe(0)
  })
})

describe('world events and modes', () => {
  it('every world event can strike without breaking the map', () => {
    for (let i = 0; i < HAPPENINGS.length; i++) {
      const s = duel()
      placeBuilding(s, world, 0, 'city', 50, 80)
      happen(s, world, i)
      expect(s.empires.every((e) => Number.isFinite(e.gold) && e.pop >= 0 && e.troops >= 0), HAPPENINGS[i].id).toBe(true)
      run(s, 2)
      expect(s.empires.reduce((n, e) => n + e.pixels, 0)).toBe(s.owner.reduce((n, o) => n + (o ? 1 : 0), 0))
    }
  })

  it('ignoring research never holds up the conquest goals, and a finished ladder stays finished', () => {
    const s = duel(), e = s.empires[0]
    e.isPlayer = true
    initGoals(s)
    const open = () => s.goals.filter((g) => !g.done).map((g) => g.kind)
    e.kills = 99; e.landings = 9; e.pockets = 9; e.tradeGold = 1e6
    for (const t of BUILDING_TYPES) e.counts[t] = 9
    for (let i = 0; i < 40; i++) { s.time += 5; stepGoals(s, world, 0) }
    expect(open()).toContain('tech') // still waiting, while everything else moved on
    expect(s.goalsDone).toBeGreaterThan(8)
    s.goals = []; s.goalNext = [999, 999]
    const gold = e.gold
    for (let i = 0; i < 5; i++) { s.time += 5; stepGoals(s, world, 0) }
    expect(s.goals).toEqual([]); expect(e.gold).toBe(gold)
  })

  it('each mode ends the way it says', () => {
    const end = (o: Partial<MatchConfig>, prep: (s: GameState) => void) => { const s = duel(o); prep(s); run(s, 2); return s }
    expect(end({ mode: 'blitz' }, () => {}).over).toBe(true) // both already hold a third
    expect(end({ mode: 'domination' }, () => {}).over).toBe(false)
    expect(end({ mode: 'timed' }, (s) => { s.time = 600 }).over).toBe(true)
    expect(end({ mode: 'survival' }, (s) => { s.time = 720; setOwner(s, world, 0, 2) }).winner).toBe(0)
    expect(end({ mode: 'kingslayer' }, (s) => { s.empires[1].kills = 12 }).winner).toBe(1)
    const hill = duel({ mode: 'hill' })
    hill.hill = { x: 50, y: 80, r: 20, by: -1, held: {} }
    run(hill, 100); expect(hill.over).toBe(false)
    run(hill, 25); expect(hill.winner).toBe(0)
  })

  it('giants are harder to run', () => {
    const s = duel()
    s.landCount = world.landCount
    refreshMods(s, s.empires[0])
    expect(s.empires[0].mods.tax).toBeCloseTo(1 - (1 / 3 - B.SPRAWL_FROM) * B.SPRAWL)
  })

  it('rules change the match', () => {
    const s = duel({ mutators: ['ignorant', 'honest', 'chosen'] })
    expect(hasRule(s, 'noTech')).toBe(true)
    expect(startResearch(s, 0, 'coinage').ok).toBe(false)
    expect(runOp(s, world, 0, 1, 'steal').ok).toBe(false)
    expect(s.empires[0].mods.tax).toBeCloseTo(1.25)
    expect(s.empires[1].mods.tax).toBe(1)
  })
})

describe('saves', () => {
  it('keep the nation, and fill in saves from before it existed', () => {
    const s = duel({ trait: 'scholars' })
    placeBuilding(s, world, 0, 'university', 50, 80)
    upgradeBuilding(s, 0, s.buildings[0].id)
    startResearch(s, 0, 'coinage'); togglePolicy(s, 0, 'conscription'); run(s, 3)
    const raw = JSON.parse(JSON.stringify(serialize(s)))
    const back = deserialize(raw, world)
    back.landCount = 1e9
    run(back, 2); run(s, 2)
    expect(back.empires[0].mods).toEqual(s.empires[0].mods)
    expect(back.empires[0].research!.left).toBeCloseTo(s.empires[0].research!.left)
    expect(back.buildings[0].level).toBe(2)

    for (const e of raw.state.empires) for (const k of ['power', 'trait', 'techs', 'research', 'policies', 'policyAt', 'buffs', 'mods', 'opinion', 'upgrades', 'opsWon', 'opsAt', 'auto']) delete e[k]
    for (const b of raw.state.buildings) { delete b.level; delete b.off }
    for (const k of ['nextHappening', 'embargo', 'hill', 'history']) delete raw.state[k]
    const old = deserialize(raw, world)
    old.landCount = 1e9
    run(old, 5)
    expect(old.empires[0].mods.tax).toBe(1)
    expect(old.buildings[0].level).toBe(1)
  })
})
