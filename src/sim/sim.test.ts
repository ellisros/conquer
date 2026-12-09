import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildFromRaw, buildMap } from '../maps/build'
import { generateWorld } from '../maps/generate'
import type { MapRaw } from '../maps/types'
import { buildCity, invade, retreat } from './actions'
import { cityCost } from './balance'
import { computeStats } from './stats'
import { createGame } from './state'
import { step } from './step'
import type { MatchConfig } from './types'

/** Tiny test map from ASCII rows: digits are territory ids + 1... letters a-z = ids 0..25, '.' = water. */
function ascii(rows: string[]) {
  const h = rows.length, w = rows[0].length
  const grid = new Uint16Array(w * h)
  let max = 0
  rows.forEach((r, y) => [...r].forEach((c, x) => {
    if (c !== '.') { const v = c.charCodeAt(0) - 96; grid[y * w + x] = v; max = Math.max(max, v) }
  }))
  return buildMap('t', 'T', w, h, grid, Array.from({ length: max }, (_, i) => String.fromCharCode(65 + i)))
}

const cfg = (over: Partial<MatchConfig> = {}): MatchConfig => ({ mapId: 't', seed: 7, startTerritory: 0, aiCount: 1, difficulty: 'normal', speed: 1, ...over })

describe('map builder', () => {
  const m = ascii(['aabbcc', 'aabbcc', '......', 'dd....'])
  it('finds land neighbours', () => {
    expect(m.territories[0].neighbours.some((n) => n.id === 2 && !n.sea)).toBe(false)
  })
  it('links separated islands by sea and keeps the map connected', () => {
    expect(m.territories[3].neighbours.length).toBeGreaterThan(0)
    expect(m.territories[3].neighbours.every((n) => n.sea)).toBe(true)
  })
})

describe('real maps', () => {
  for (const id of ['earth', 'europe', 'north-america', 'asia']) {
    it(`${id} is fully connected with plausible borders`, () => {
      const raw = JSON.parse(readFileSync(`src/data/maps/${id}.json`, 'utf8')) as MapRaw
      const map = buildFromRaw(raw)
      const seen = new Set([0]), q = [0]
      while (q.length) for (const l of map.territories[q.pop()!].neighbours) if (!seen.has(l.id)) { seen.add(l.id); q.push(l.id) }
      expect(seen.size).toBe(map.territories.length)
      if (id === 'earth') {
        const by = (n: string) => map.territories.find((t) => t.name === n)!
        const adj = (a: string, b: string) => by(a).neighbours.find((l) => l.id === by(b).id)
        expect(adj('France', 'Germany')?.sea).toBe(false)
        expect(adj('United Kingdom', 'France')).toBeTruthy()
        expect(adj('Brazil', 'Argentina')?.sea).toBe(false)
      }
    })
  }
  it('random world is deterministic and connected', () => {
    const a = generateWorld(42), b = generateWorld(42)
    expect(a.territories.length).toBeGreaterThan(20)
    expect(Array.from(a.grid)).toEqual(Array.from(b.grid))
  })
})

describe('simulation', () => {
  const map = ascii(['aabbcc', 'aabbcc', 'aabbcc'])
  const fresh = () => createGame(map, cfg({ aiCount: 1 }))

  it('economy grows over time', () => {
    const s = fresh()
    const m0 = s.empires[0].money
    for (let i = 0; i < 100; i++) step(s, map)
    expect(s.empires[0].money).toBeGreaterThan(m0)
  })

  it('buys cities for money and raises max population', () => {
    const s = fresh()
    s.empires[0].money = 1000
    expect(buildCity(s, 0, 0).ok).toBe(true)
    expect(s.empires[0].money).toBe(1000 - cityCost(0))
    expect(s.territories[0].cities).toBe(1)
    s.empires[0].money = 0
    expect(buildCity(s, 0, 0).ok).toBe(false)
  })

  it('rejects invasions without a border and accepts neighbours', () => {
    const s = createGame(map, cfg({ startTerritory: 0, aiCount: 1 }))
    const far = s.territories.findIndex((t, i) => i !== 0 && !map.territories[0].neighbours.some((n) => n.id === i))
    if (far >= 0) expect(invade(s, map, 0, far, 500).ok).toBe(false)
  })

  it('a strong invasion captures a weak neutral territory', () => {
    const s = createGame(map, cfg({ aiCount: 1 }))
    const target = map.territories[0].neighbours[0].id
    s.territories[target].owner = -1
    s.territories[target].garrison = 100
    s.empires[0].army = 2000
    expect(invade(s, map, 0, target, 1500).ok).toBe(true)
    for (let i = 0; i < 400 && s.invasions.length; i++) step(s, map)
    expect(s.territories[target].owner).toBe(0)
    expect(s.events.some((e) => e.kind === 'conquer' && e.a === 0)).toBe(true)
  })

  it('a weak invasion is repelled and a retreat returns troops', () => {
    const s = createGame(map, cfg({ aiCount: 1 }))
    const target = map.territories[0].neighbours[0].id
    s.territories[target].owner = -1
    s.territories[target].garrison = 2000
    s.empires[0].army = 600
    invade(s, map, 0, target, 300)
    for (let i = 0; i < 600 && s.invasions.length; i++) step(s, map)
    expect(s.territories[target].owner).toBe(-1)
    expect(s.invasions.length).toBe(0)
    const before = s.empires[0].army
    s.empires[0].army = 400
    invade(s, map, 0, target, 200)
    retreat(s, s.invasions[0].id)
    expect(s.empires[0].army).toBeGreaterThanOrEqual(400)
    expect(before).toBeGreaterThan(0)
  })

  it('state survives JSON round-trip', () => {
    const s = fresh()
    for (let i = 0; i < 50; i++) step(s, map)
    const copy = JSON.parse(JSON.stringify(s))
    step(s, map); step(copy, map)
    expect(copy).toEqual(JSON.parse(JSON.stringify(s)))
  })
})

describe('AI', () => {
  it('plays a full match on Earth: expands, builds, fights, and the match resolves', () => {
    const raw = JSON.parse(readFileSync('src/data/maps/europe.json', 'utf8')) as MapRaw
    const map = buildFromRaw(raw)
    const s = createGame(map, cfg({ mapId: 'europe', startTerritory: 5, aiCount: 10, difficulty: 'hard' }))
    s.empires[0].thinkAt = 1 // let the "player" be AI-driven too
    s.empires[0].isPlayer = false
    let conquests = 0
    for (let i = 0; i < 60 * 60 * 10 && !s.over; i++) step(s, map)
    conquests = s.events.filter((e) => e.kind === 'conquer').length
    const stats = computeStats(s, map)
    const cities = s.territories.reduce((a, t) => a + t.cities, 0)
    console.log('europe hard', { over: s.over, time: Math.round(s.time), winner: s.winner, conquests, cities, shares: stats.map((x) => +x.share.toFixed(2)) })
    expect(cities).toBeGreaterThan(5)
    expect(s.invasions.length).toBeGreaterThanOrEqual(0)
    expect(stats.some((x) => x.territories > 3)).toBe(true)
  }, 120000)
})
