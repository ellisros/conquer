import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { generateWorld } from '../world/generate'
import type { WorldRaw } from '../world/types'
import { buildFromRaw, prepareWorld } from '../world/world'
import { startAttack, retreat } from './attacks'
import { launchBoat } from './boats'
import { acceptOffer, atPeace, breakPact, peaceWill, proposePeace, stepDiplomacy } from './diplomacy'
import { launchMissile } from './missiles'
import { collapsePockets } from './pockets'
import { B, captureRate } from './balance'
import { canPlace, placeBuilding, reindexBuildings } from './buildings'
import { refreshMods } from './nation'
import { deserialize, serialize } from './save'
import { createGame, spawnPlayer } from './state'
import { step } from './step'
import { setOwner } from './territory'
import type { GameState, MatchConfig } from './types'

/** Land everywhere except a channel of water between x=lo..hi (if given). */
function flatWorld(w = 300, h = 160, channel?: [number, number]) {
  const land = new Uint8Array(w * h).fill(1)
  if (channel) for (let y = 0; y < h; y++) for (let x = channel[0]; x < channel[1]; x++) land[y * w + x] = 0
  return prepareWorld('t', 'T', w, h, land, () => 0)
}

const cfg = (over: Partial<MatchConfig> = {}): MatchConfig => ({ worldId: 't', seed: 7, startX: 40, startY: 80, playerName: 'Tester', aiCount: 1, difficulty: 'normal', speed: 1, ...over })

/** Game with two empires and hand-painted ownership: empire 0 on the left, empire 1 on the right. */
function duel(world = flatWorld(), split = 100, gap = 0): GameState {
  const s = createGame(world, cfg())
  for (let p = 0; p < s.owner.length; p++) setOwner(s, world, p, 0)
  s.buildings = []
  s.empires.forEach((e) => { e.trait = ''; e.policies = [] })
  reindexBuildings(s)
  s.empires.forEach((e) => refreshMods(s, e))
  for (let y = 0; y < world.h; y++) for (let x = 0; x < world.w; x++) {
    const p = y * world.w + x
    if (!world.land[p]) continue
    if (x < split) setOwner(s, world, p, 1)
    else if (x >= split + gap && x < split + gap + 60) setOwner(s, world, p, 2)
  }
  s.empires[0].troops = 5000; s.empires[1].troops = 400
  s.empires[0].gold = 5000
  return s
}

describe('capture rate', () => {
  it('more troops take land clearly faster, without exploding', () => {
    const [a, b, c] = [captureRate(100), captureRate(1000), captureRate(10000)]
    expect(b).toBeGreaterThan(a * 4) // 10x the army is ~4.5x the speed
    expect(c).toBeGreaterThan(b * 4)
    expect(c / a).toBeLessThan(30)
    expect(c).toBeLessThan(1000)
  })

  it('a wider front takes more pixels per second', () => {
    expect(captureRate(1000, false, 1000)).toBeGreaterThan(captureRate(1000, false, 100) * 2)
  })

  it('a bigger attack conquers the same free land sooner', () => {
    const time = (troops: number) => {
      const world = flatWorld(400, 200)
      const s = createGame(world, cfg({ startX: 200, startY: 100 }))
      s.empires.forEach((e) => { e.thinkAt = Infinity })
      spawnPlayer(s, world, 200, 100)
      const p = s.empires[0]
      const goal = p.pixels + 1500
      p.troops = troops
      startAttack(s, world, 0, -1, troops)
      let t = 0
      while (p.pixels < goal && t < 600) { step(s, world); t++ }
      return t
    }
    expect(time(20000)).toBeLessThan(time(2000) / 3.5)
  })
})

describe('pixel warfare', () => {
  const world = flatWorld()

  it('captures pixels one by one from the border, paying troops', () => {
    const s = duel(world)
    const before = s.empires[0].pixels
    const t0 = s.empires[0].troops
    expect(startAttack(s, world, 0, 1, 2000, 120, 80).ok).toBe(true)
    for (let i = 0; i < 30; i++) step(s, world)
    const gained = s.empires[0].pixels - before
    expect(gained).toBeGreaterThan(20)
    expect(s.empires[1].pixels).toBeLessThan(60 * world.h)
    expect(s.empires[0].troops + s.attacks[0].troops).toBeLessThan(t0)
    // Everything captured is connected to the starting border: a column strip, never a jump.
    for (let p = 0; p < s.owner.length; p++) if (s.owner[p] === 1 && p % world.w >= 100 && (p % world.w) > 100 + 40) throw new Error('jumped ahead of the front')
  })

  it('more troops capture faster', () => {
    const gain = (troops: number) => {
      const s = duel(world)
      s.empires[0].troops = troops
      s.empires[1].troops = 0
      startAttack(s, world, 0, 1, troops)
      for (let i = 0; i < 50; i++) step(s, world)
      return s.empires[0].pixels - 100 * world.h
    }
    const slow = gain(200), fast = gain(3000)
    expect(fast).toBeGreaterThan(slow * 2)
  })

  it('cannot attack through a third country to reach unclaimed land', () => {
    const s = duel(world, 80, 0) // E0 | E1 | neutral
    const r = startAttack(s, world, 0, -1, 1000)
    expect(r.ok).toBe(false)
    for (let i = 0; i < 40; i++) step(s, world)
    for (let p = 0; p < s.owner.length; p++) if (p % world.w >= 140 && s.owner[p] === 1) throw new Error('captured through another country')
  })

  it('attackers run dry and a retreat returns troops', () => {
    const s = duel(world)
    s.empires[1].troops = 50000
    s.empires[1].thinkAt = Infinity // or it would win the match before the attack is spent
    startAttack(s, world, 0, 1, 300)
    for (let i = 0; i < 400 && s.attacks.length; i++) step(s, world)
    expect(s.attacks.length).toBe(0)
    s.empires[0].troops = 500
    startAttack(s, world, 0, 1, 200)
    const id = s.attacks[0].id
    retreat(s, id)
    expect(s.empires[0].troops).toBeGreaterThanOrEqual(499)
  })
})

describe('buildings', () => {
  it('city raises max population and costs gold; spacing and ownership are enforced', () => {
    const world = flatWorld()
    const s = duel(world)
    step(s, world)
    const max0 = s.empires[0].maxPop
    const g0 = s.empires[0].gold
    expect(placeBuilding(s, world, 0, 'city', 50, 50).ok).toBe(true)
    step(s, world)
    expect(s.empires[0].maxPop).toBeGreaterThan(max0 + B.CITY_POP - 1)
    expect(s.empires[0].gold).toBeLessThan(g0)
    expect(canPlace(s, world, 0, 'city', 52, 51).ok).toBe(false)
    expect(canPlace(s, world, 0, 'city', 250, 50).ok).toBe(false)
  })

  it('ports need ocean coast', () => {
    const world = flatWorld(400, 200, [150, 250])
    const s = duel(world, 150)
    expect(canPlace(s, world, 0, 'port', 20, 100).ok).toBe(false)
    expect(canPlace(s, world, 0, 'port', 149, 100).ok).toBe(true)
  })

  it('factories lay railroads that boost the economy once built', () => {
    const world = flatWorld()
    const s = duel(world)
    placeBuilding(s, world, 0, 'city', 20, 40)
    placeBuilding(s, world, 0, 'factory', 70, 60)
    expect(s.rails.length).toBeGreaterThan(0)
    for (let i = 0; i < 400; i++) step(s, world)
    expect(s.empires[0].railBoost).toBeGreaterThan(0)
  })

  it('rails cross ragged borders with holes in the territory', () => {
    const world = flatWorld()
    const s = duel(world)
    for (let y = 0; y < world.h; y++) for (let x = 0; x < 100; x++) if ((x + 2 * y) % 6 === 3) setOwner(s, world, y * world.w + x, 0)
    placeBuilding(s, world, 0, 'city', 20, 40)
    placeBuilding(s, world, 0, 'factory', 70, 60)
    expect(s.rails.length).toBe(1)
    for (let i = 0; i < 400; i++) step(s, world)
    expect(s.rails[0]?.broken).toBe(false)
    expect(s.empires[0].railBoost).toBeGreaterThan(0)
  })

  it('defence posts raise capture cost and fire back with visible shots', () => {
    const world = flatWorld()
    const base = (post: boolean) => {
      const s = duel(world)
      s.empires[1].troops = 600
      if (post) placeBuilding(s, world, 1, 'post', 130, 80, true)
      s.empires[0].troops = 600
      startAttack(s, world, 0, 1, 600, 140, 80)
      let shots = 0
      for (let i = 0; i < 120; i++) { step(s, world); shots += s.fx.filter((f) => f.k === 'shot').length; s.fx.length = 0 }
      return { gain: s.empires[0].pixels - 100 * world.h, shots }
    }
    const open = base(false), guarded = base(true)
    expect(guarded.shots).toBeGreaterThan(0)
    expect(guarded.gain).toBeLessThan(open.gain)
  })

  it('trade ships sail between ports and pay gold on arrival', () => {
    const world = flatWorld(400, 200, [100, 250])
    const s = createGame(world, cfg())
    for (let p = 0; p < s.owner.length; p++) setOwner(s, world, p, 0)
    for (let y = 0; y < 200; y++) for (let x = 0; x < 400; x++) {
      if (!world.land[y * 400 + x]) continue
      if ((x >= 40 && x < 100) || (x >= 250 && x < 290)) setOwner(s, world, y * 400 + x, x < 100 ? 1 : 2)
    }
    s.buildings = []
    reindexBuildings(s)
    expect(placeBuilding(s, world, 0, 'port', 99, 100, true).ok).toBe(true)
    expect(placeBuilding(s, world, 1, 'port', 250, 100, true).ok).toBe(true)
    let sailed = false
    const g0 = s.empires[0].gold
    for (let i = 0; i < 2500; i++) { step(s, world); if (s.ships.length) sailed = true }
    expect(sailed).toBe(true)
    expect(s.events.some((e) => e.kind === 'trade')).toBe(true)
    expect(s.empires[0].gold).toBeGreaterThan(g0)
  })
})

describe('saves', () => {
  it('round-trips ownership, buildings and attacks', () => {
    const world = flatWorld()
    const s = duel(world)
    placeBuilding(s, world, 0, 'city', 30, 30)
    startAttack(s, world, 0, 1, 1000, 120, 80)
    for (let i = 0; i < 20; i++) step(s, world)
    const copy = deserialize(JSON.parse(JSON.stringify(serialize(s))), world)
    expect(Array.from(copy.owner)).toEqual(Array.from(s.owner))
    expect(copy.empires[0].pixels).toBe(s.empires[0].pixels)
    expect(copy.empires[0].edge.length).toBe(s.empires[0].edge.length)
    expect(copy.buildings.length).toBe(s.buildings.length)
    for (let i = 0; i < 20; i++) step(copy, world)
    expect(copy.empires[0].pixels).toBeGreaterThan(s.empires[0].pixels - 1)
  })
})

describe('worlds', () => {
  it('earth is 2064x1090 with plenty of land and several landmasses', () => {
    const w = buildFromRaw(JSON.parse(readFileSync('src/data/worlds/earth.json', 'utf8')) as WorldRaw)
    expect(w.w).toBe(2064)
    expect(w.h).toBe(1090)
    expect(w.landCount).toBeGreaterThan(300000)
    expect(w.masses.filter((m) => m.size > 20000).length).toBeGreaterThanOrEqual(4)
    expect(w.nav.some((v) => v === 1)).toBe(true)
  })
  it('random world is deterministic', () => {
    const a = generateWorld(42), b = generateWorld(42)
    expect(a.landCount).toBeGreaterThan(200000)
    expect(a.landCount).toBe(b.landCount)
  }, 30000)
})

describe('AI', () => {
  it('fictional countries start small, spread out, and then expand, build and fight', () => {
    const world = buildFromRaw(JSON.parse(readFileSync('src/data/worlds/earth.json', 'utf8')) as WorldRaw)
    const s = createGame(world, cfg({ worldId: 'earth', startX: 1000, startY: 300, aiCount: 12, difficulty: 'hard' }))
    const startLand = s.empires.reduce((a, e) => a + e.pixels, 0)
    expect(startLand / world.landCount).toBeLessThan(0.05)
    expect(new Set(s.empires.map((e) => e.name)).size).toBe(13)
    s.empires[0].isPlayer = false
    s.empires[0].thinkAt = 1
    const t = Date.now()
    for (let i = 0; i < 6000 && !s.over; i++) step(s, world)
    const owned = s.empires.reduce((a, e) => a + e.pixels, 0)
    console.log('AI match', { ms: Date.now() - t, time: Math.round(s.time), over: s.over, grown: +(owned / startLand).toFixed(1), buildings: s.buildings.length, rails: s.rails.length, shares: s.empires.map((e) => +(e.pixels / world.landCount).toFixed(3)) })
    expect(owned).toBeGreaterThan(startLand * 2)
    expect(s.buildings.length).toBeGreaterThan(13)
  }, 120000)
})

describe('spawning and growth shape', () => {
  it('player picks a spot on a disc; expansion grows as a compact front, not scattered pixels', () => {
    const world = flatWorld(400, 300)
    const s = createGame(world, cfg({ startX: -1, startY: -1, aiCount: 3 }))
    expect(s.empires[0].pixels).toBe(0)
    expect(s.empires[0].name).toBe('Tester')
    expect(spawnPlayer(s, world, 200, 150)).toBe(true)
    const r = B.START_RADIUS + 1
    expect(s.empires[0].pixels).toBeGreaterThan(Math.PI * r * r * 0.8)
    s.empires[0].troops = 3000
    startAttack(s, world, 0, -1, 3000)
    for (let i = 0; i < 150; i++) step(s, world)
    // Compactness: few unclaimed holes inside the player's bounding box near the centre.
    const e = s.empires[0]
    const cx = Math.round(e.sx / e.pixels), cy = Math.round(e.sy / e.pixels)
    const rad = Math.sqrt(e.pixels / Math.PI) * 0.8
    let inside = 0, holes = 0
    for (let y = cy - rad; y <= cy + rad; y++) for (let x = cx - rad; x <= cx + rad; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > rad * rad) continue
      inside++
      if (s.owner[Math.round(y) * world.w + Math.round(x)] !== 1) holes++
    }
    expect(e.pixels).toBeGreaterThan(1000)
    expect(holes / inside).toBeLessThan(0.02)
  })
})

describe('army and economy', () => {
  it('troops train toward armyShare of the population at a steady rate; workers pay gold', () => {
    const world = flatWorld()
    const s = duel(world)
    const e = s.empires[0]
    e.troops = 0; e.pop = 10000; e.armyShare = 0.3
    step(s, world)
    const perSec = e.troops / B.STEP
    expect(perSec).toBeCloseTo(e.pop * B.TRAIN_RATE * (1 + e.railBoost), -1)
    for (let i = 0; i < 2000; i++) step(s, world)
    expect(e.troops + e.away).toBeLessThanOrEqual(e.pop * e.armyShare * 1.01)
    const lowArmy = (() => { const t = duel(world); t.empires[0].armyShare = 0.1; for (let i = 0; i < 600; i++) step(t, world); return t.empires[0].income })()
    const highArmy = (() => { const t = duel(world); t.empires[0].armyShare = 0.7; for (let i = 0; i < 600; i++) step(t, world); return t.empires[0].income })()
    expect(lowArmy).toBeGreaterThan(highArmy)
  })

  it('battle deaths come out of both populations', () => {
    const world = flatWorld()
    const s = duel(world)
    // Start at the cap so regrowth can't mask the casualties.
    s.empires.forEach((e) => { e.pop = e.pixels * B.POP_PER_PIXEL + e.counts.city * B.CITY_POP })
    s.empires[0].troops = 4000; s.empires[1].troops = 2000
    s.empires.forEach((e) => { e.armyShare = 0 })
    startAttack(s, world, 0, 1, 4000, 120, 80)
    const p0 = s.empires[0].pop, p1 = s.empires[1].pop
    for (let i = 0; i < 20; i++) step(s, world)
    expect(s.empires[1].pop).toBeLessThan(p1 - 50)
    expect(s.empires[0].pop).toBeLessThan(p0 + 400) // growth cannot hide the losses entirely
  })
})

describe('boats, pockets and goals', () => {
  it('a boat sails across water and lands an invasion', () => {
    const world = flatWorld(400, 200, [100, 250])
    const s = duel(world, 100)
    // Empire 1 owns the far shore.
    for (let y = 0; y < 200; y++) for (let x = 250; x < 400; x++) setOwner(s, world, y * 400 + x, x < 320 ? 2 : 0)
    for (let y = 0; y < 200; y++) for (let x = 0; x < 60; x++) setOwner(s, world, y * 400 + x, 0) // stay under the victory line
    s.empires[0].troops = 3000; s.empires[1].troops = 50
    expect(startAttack(s, world, 0, 1, 500).ok).toBe(false)
    expect(launchBoat(s, world, 0, 260, 100, 1500)).toEqual({ ok: true })
    expect(s.boats.length).toBe(1)
    let landed = false
    for (let i = 0; i < 400 && !landed; i++) { step(s, world); landed = s.events.some((e) => e.kind === 'landed') }
    expect(landed).toBe(true)
    for (let i = 0; i < 50; i++) step(s, world)
    let far = 0
    for (let y = 0; y < 200; y++) for (let x = 250; x < 400; x++) if (s.owner[y * 400 + x] === 1) far++
    expect(far).toBeGreaterThan(50)
    expect(s.empires[0].landings).toBe(1)
  })

  it('an unclaimed hole and a cut-off enclave inside one empire collapse into it', () => {
    const world = flatWorld()
    const s = duel(world, 200) // empire 0 owns x < 200
    for (let y = 40; y < 50; y++) for (let x = 40; x < 50; x++) setOwner(s, world, y * world.w + x, 0)
    for (let y = 90; y < 96; y++) for (let x = 90; x < 96; x++) setOwner(s, world, y * world.w + x, 2)
    const before = s.empires[0].pixels
    collapsePockets(s, world)
    expect(s.empires[0].pixels).toBe(before + 136)
    expect(s.empires[0].pockets).toBe(2)
  })

  it('goals pay out and the ladder refills; conquering loots the treasury', () => {
    const world = flatWorld(600, 160)
    const s = duel(world)
    s.empires[0].isPlayer = true
    s.empires[1].gold = 777
    s.empires[1].thinkAt = Infinity // no shopping spree before it falls
    s.empires[1].troops = 0
    s.empires[0].troops = 60000
    s.empires[1].armyShare = 0
    startAttack(s, world, 0, 1, 60000)
    const g0 = s.empires[0].gold
    for (let i = 0; i < 600 && s.empires[1].alive; i++) step(s, world)
    expect(s.empires[1].alive).toBe(false)
    expect(s.events.find((e) => e.kind === 'loot')!.n).toBeGreaterThanOrEqual(777)
    expect(s.events.some((e) => e.kind === 'goal')).toBe(true)
    expect(s.empires[0].gold).toBeGreaterThan(g0 + 777)
    expect(s.goals.filter((g) => !g.done).length).toBe(4) // three conquest goals and one about the nation
  })
})

describe('diplomacy', () => {
  it('a treaty stops fighting, blocks attacks both ways, then expires', () => {
    const world = flatWorld()
    const s = duel(world)
    s.empires.forEach((e) => { e.troops = 3000; e.thinkAt = Infinity })
    s.time = 200
    expect(startAttack(s, world, 0, 1, 500).ok).toBe(true)
    // A busy, outgunned turtle says yes.
    s.empires[1].persona = 'turtle'; s.empires[1].troops = 400
    let r = proposePeace(s, 0, 1)
    for (let i = 0; i < 20 && !r.accepted; i++) { s.asks = []; r = proposePeace(s, 0, 1) }
    expect(r.accepted).toBe(true)
    expect(s.attacks.length).toBe(0) // the front came home
    expect(startAttack(s, world, 0, 1, 500).ok).toBe(false)
    expect(startAttack(s, world, 1, 0, 100).ok).toBe(false)
    s.time += B.PACT_TIME + 1
    stepDiplomacy(s)
    expect(atPeace(s, 0, 1)).toBe(false)
    expect(s.events.some((e) => e.kind === 'pactEnd')).toBe(true)
    expect(startAttack(s, world, 0, 1, 500).ok).toBe(true)
  })

  it('asking again too soon is refused; breaking a treaty is remembered', () => {
    const world = flatWorld()
    const s = duel(world)
    s.time = 200
    s.empires[1].persona = 'warlord'; s.empires[0].troops = 10; s.empires[1].troops = 5000
    expect(proposePeace(s, 0, 1).accepted).toBe(false) // a warlord with the bigger army laughs
    expect(proposePeace(s, 0, 1).ok).toBe(false)
    s.offers.push({ from: 1, to: 0, until: s.time + 25 })
    expect(acceptOffer(s, 1, 0).ok).toBe(true)
    breakPact(s, 0, 1)
    expect(atPeace(s, 0, 1)).toBe(false)
    expect(s.empires[1].betrayedBy).toBe(0)
    expect(peaceWill(s, 0, 1)).toBe(0)
  })
})

describe('expansion shape', () => {
  it('taking free land leans toward the click but keeps widening', () => {
    const world = flatWorld(400, 200)
    const s = createGame(world, cfg({ startX: 200, startY: 100 }))
    s.empires.forEach((e) => { e.thinkAt = Infinity })
    spawnPlayer(s, world, 200, 100)
    const p = s.empires[0]
    const cx0 = p.sx / p.pixels, cy0 = p.sy / p.pixels, px0 = p.pixels
    p.troops = 2000
    const left0 = Math.min(...p.edge.map((q) => q % world.w))
    // Click far to the right.
    expect(startAttack(s, world, 0, -1, 600, 380, 100).ok).toBe(true)
    for (let i = 0; i < 80; i++) step(s, world)
    expect(p.pixels).toBeGreaterThan(px0 * 2)
    const shift = p.sx / p.pixels - cx0
    expect(shift).toBeGreaterThan(2) // leans toward the click...
    expect(Math.abs(p.sy / p.pixels - cy0)).toBeLessThan(1.5) // ...along the click's line
    expect(Math.min(...p.edge.map((q) => q % world.w))).toBeLessThan(left0 - 1) // and the far side still grows
  })
})

const why = (r: { ok: boolean; reason?: string }) => r.reason ?? ''

describe('missiles', () => {
  const armed = () => {
    const world = flatWorld()
    const s = duel(world)
    s.empires.forEach((e) => { e.thinkAt = Infinity })
    s.empires[0].gold = 1e5; s.empires[1].gold = 1e5
    expect(placeBuilding(s, world, 0, 'silo', 20, 80).ok).toBe(true)
    return { s, world }
  }
  const fly = (s: GameState, world: ReturnType<typeof flatWorld>, secs = 6) => { for (let i = 0; i < secs * 10; i++) step(s, world) }

  it('needs a silo, gold, and a ready silo; refuses own land', () => {
    const { s, world } = armed()
    expect(why(launchMissile(s, world, 1, 'atom', 40, 80))).toMatch(/silo/i)
    expect(why(launchMissile(s, world, 0, 'atom', 30, 80))).toMatch(/own land/)
    s.empires[0].gold = 10
    expect(launchMissile(s, world, 0, 'atom', 130, 80).ok).toBe(false)
    s.empires[0].gold = 1e5
    expect(launchMissile(s, world, 0, 'atom', 130, 80).ok).toBe(true)
    expect(why(launchMissile(s, world, 0, 'atom', 130, 80))).toMatch(/reloading/)
  })

  it('an atom bomb burns ground zero to unclaimed land and destroys buildings', () => {
    const { s, world } = armed()
    expect(placeBuilding(s, world, 1, 'city', 130, 80).ok).toBe(true)
    const px0 = s.empires[1].pixels
    expect(launchMissile(s, world, 0, 'atom', 130, 80).ok).toBe(true)
    fly(s, world)
    expect(s.missiles.length).toBe(0)
    expect(s.owner[80 * world.w + 130]).toBe(0)
    expect(s.empires[1].pixels).toBeLessThan(px0 - 400)
    expect(s.buildings.some((b) => b.owner === 1)).toBe(false)
  })

  it('a strike kills troops and buildings but keeps the land', () => {
    const { s, world } = armed()
    expect(placeBuilding(s, world, 1, 'factory', 130, 80).ok).toBe(true)
    s.empires[1].troops = 4000
    const px0 = s.empires[1].pixels
    expect(launchMissile(s, world, 0, 'strike', 130, 80).ok).toBe(true)
    fly(s, world)
    expect(s.empires[1].pixels).toBe(px0)
    expect(s.empires[1].troops).toBeLessThan(4000)
    expect(s.buildings.some((b) => b.owner === 1)).toBe(false)
  })

  it('air defence shoots missiles down and then reloads', () => {
    const { s, world } = armed()
    expect(placeBuilding(s, world, 1, 'sam', 140, 80).ok).toBe(true)
    s.rng = 1
    let downed = 0
    for (let i = 0; i < 12; i++) {
      for (const b of s.buildings) b.nextShot = 0
      const before = s.empires[1].intercepts
      expect(launchMissile(s, world, 0, 'strike', 125, 60).ok).toBe(true)
      fly(s, world)
      downed += s.empires[1].intercepts - before
    }
    expect(downed).toBeGreaterThan(6)
    expect(downed).toBeLessThan(12)
  })

  it('no launches at treaty partners', () => {
    const { s, world } = armed()
    s.pacts.push({ a: 0, b: 1, until: 999 })
    expect(why(launchMissile(s, world, 0, 'strike', 130, 80))).toMatch(/treaty/i)
  })

  it('missiles in flight survive save and load', () => {
    const { s, world } = armed()
    expect(launchMissile(s, world, 0, 'atom', 130, 80).ok).toBe(true)
    const back = deserialize(JSON.parse(JSON.stringify(serialize(s))), world)
    expect(back.missiles.length).toBe(1)
  })
})

describe('barracks', () => {
  it('speed up training', () => {
    const run = (n: number) => {
      const world = flatWorld()
      const s = duel(world)
      s.empires.forEach((e) => { e.thinkAt = Infinity })
      s.empires[0].troops = 0
      for (let i = 0; i < n; i++) expect(placeBuilding(s, world, 0, 'barracks', 20 + i * 20, 80, true).ok).toBe(true)
      for (let i = 0; i < 50; i++) step(s, world)
      return s.empires[0].troops
    }
    expect(run(3)).toBeGreaterThan(run(0) * 1.3)
  })
})

describe('achievements', () => {
  it('a couple hundred, unique ids, and every check runs on a live match', async () => {
    const { ACHIEVEMENTS, due } = await import('../game/achievements')
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(200)
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length)
    const world = flatWorld()
    const s = duel(world)
    const c = { e: s.empires[0], s, land: world.landCount, t: {}, career: { matches: 0, wins: 0, kills: 0, launches: 0, techs: 0 }, speed: 1, troopPct: 50 }
    const none = due(c, new Set())
    s.empires[0].gold = 60000
    const rich = due(c, new Set()).map((a) => a.id)
    expect(rich).toContain('hoarder')
    expect(rich).toContain('gold-25000')
    expect(none.map((a) => a.id)).not.toContain('hoarder')
  })
})
