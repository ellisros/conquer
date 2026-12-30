import type { World } from '../world/types'
import { reindexBuildings } from './buildings'
import { rebuildTerritory } from './territory'
import { freshNation } from './state'
import { firstHappening } from './happenings'
import { perType, type Empire, type GameState } from './types'

export interface SavedGame {
  v: 2
  state: Omit<GameState, 'owner' | 'edgePos' | 'postsBy' | 'bgrid' | 'byId' | 'byType' | 'changed' | 'fx' | 'empires'> & { empires: Omit<Empire, 'edge'>[] }
  /** alternating run lengths over the owner array: [value, run, value, run, ...] */
  ownerRle: number[]
}

export function serialize(s: GameState): SavedGame {
  const rle: number[] = []
  let cur = s.owner[0], run = 0
  for (let i = 0; i < s.owner.length; i++) {
    if (s.owner[i] === cur) run++
    else { rle.push(cur, run); cur = s.owner[i]; run = 1 }
  }
  rle.push(cur, run)
  const { owner: _o, edgePos: _e, postsBy: _p, bgrid: _g, byId: _i, byType: _t, changed: _c, fx: _f, empires, attacks, ...rest } = s
  void _o; void _i; void _t; void _e; void _g; void _p; void _c; void _f
  return {
    v: 2,
    ownerRle: rle,
    state: {
      ...rest,
      empires: empires.map(({ edge: _edge, ...e }) => (void _edge, e)),
      attacks: attacks.map(({ heap: _h, queued: _q, reseedAt: _r, ...a }) => (void _h, void _q, void _r, a)),
    },
  }
}

export function deserialize(save: SavedGame, w: World): GameState {
  const owner = new Uint8Array(w.w * w.h)
  let p = 0
  for (let i = 0; i < save.ownerRle.length; i += 2) { owner.fill(save.ownerRle[i], p, p + save.ownerRle[i + 1]); p += save.ownerRle[i + 1] }
  const s = {
    ...save.state,
    owner,
    edgePos: new Int32Array(owner.length).fill(-1),
    postsBy: [],
    bgrid: new Map(),
    byId: new Map(),
    byType: {},
    buildings: save.state.buildings.map((b) => ({ ...b, level: b.level ?? 1, off: b.off ?? 0 })),
    nextHappening: save.state.nextHappening ?? save.state.time + firstHappening(),
    embargo: save.state.embargo ?? [],
    landCount: w.landCount,
    hill: save.state.hill ?? null,
    history: save.state.history ?? [],
    goalNext: save.state.goalNext ?? Array(2).fill(Math.max(-1, ...save.state.goals.map((g) => g.id)) + 1),
    changed: [],
    fx: [],
    fullRepaint: true,
    // saves from before diplomacy
    pacts: save.state.pacts ?? [],
    missiles: save.state.missiles ?? [],
    craters: save.state.craters ?? [],
    offers: save.state.offers ?? [],
    asks: save.state.asks ?? [],
    empires: save.state.empires.map((e) => ({ ...freshNation(), ...e, counts: perType(() => 0), betrayedBy: e.betrayedBy ?? -1, launched: e.launched ?? 0, intercepts: e.intercepts ?? 0, edge: [] })),
  } as unknown as GameState // reindexBuildings fills the building indexes
  rebuildTerritory(s, w)
  reindexBuildings(s)
  return s // attacks reseed themselves on their first step
}
