import type { World } from '../world/types'
import { RANKS } from './balance'
import { pushEvent } from './events'
import type { Empire, GameState, Goal } from './types'

type Spec = Omit<Goal, 'id' | 'done' | 'doneAt'>

/** The objective ladder: early goals teach the systems, later ones push toward victory. */
const LADDER: Spec[] = [
  { kind: 'land', target: 700, reward: 150, text: 'Expand to 700 px' },
  { kind: 'build', type: 'city', target: 2, reward: 200, text: 'Own 2 cities' },
  { kind: 'build', type: 'factory', target: 1, reward: 250, text: 'Build a factory' },
  { kind: 'land', target: 2500, reward: 350, text: 'Expand to 2,500 px' },
  { kind: 'conquer', target: 1, reward: 500, text: 'Destroy a country' },
  { kind: 'build', type: 'port', target: 1, reward: 300, text: 'Build a port' },
  { kind: 'pocket', target: 1, reward: 400, text: 'Encircle a pocket of land' },
  { kind: 'boat', target: 1, reward: 450, text: 'Land a boat invasion' },
  { kind: 'land', target: 8000, reward: 700, text: 'Expand to 8,000 px' },
  { kind: 'build', type: 'barracks', target: 1, reward: 300, text: 'Build barracks' },
  { kind: 'trade', target: 400, reward: 500, text: 'Earn 400 gold from trade' },
  { kind: 'build', type: 'silo', target: 1, reward: 800, text: 'Build a missile silo' },
  { kind: 'conquer', target: 3, reward: 900, text: 'Destroy 3 countries' },
  { kind: 'build', type: 'post', target: 2, reward: 400, text: 'Guard borders with 2 defence posts' },
  { kind: 'share', target: 0.05, reward: 1500, text: 'Hold 5% of the world' },
  { kind: 'conquer', target: 6, reward: 1800, text: 'Destroy 6 countries' },
  { kind: 'share', target: 0.12, reward: 3000, text: 'Hold 12% of the world' },
  { kind: 'conquer', target: 12, reward: 4000, text: 'Destroy 12 countries' },
  { kind: 'share', target: 0.25, reward: 6000, text: 'Hold 25% of the world' },
]
const ACTIVE = 3

export function goalValue(g: Goal, e: Empire, w: World): number {
  switch (g.kind) {
    case 'land': return e.pixels
    case 'build': return e.counts[g.type!]
    case 'conquer': return e.kills
    case 'trade': return e.tradeGold
    case 'share': return e.pixels / w.landCount
    case 'boat': return e.landings
    case 'pocket': return e.pockets
  }
}

export function initGoals(s: GameState) {
  s.goals = []
  s.goalsDone = 0
  for (let i = 0; i < ACTIVE; i++) s.goals.push({ ...LADDER[i], id: i, done: false })
}

/** Player objectives and rank-ups. Rewards are paid in gold and announced as events. */
export function stepGoals(s: GameState, w: World, id: number) {
  const e = s.empires[id]
  if (!e.alive || !e.pixels) return
  for (const g of s.goals) {
    if (g.done || goalValue(g, e, w) < g.target) continue
    g.done = true
    g.doneAt = s.time
    e.gold += g.reward
    s.goalsDone++
    pushEvent(s, 'goal', id, g.id, g.reward)
  }
  // Retire finished goals and pull the next ones off the ladder.
  const next = s.goals.reduce((m, g) => Math.max(m, g.id), -1) + 1
  let k = next
  s.goals = s.goals.filter((g) => !g.done || s.time - (g.doneAt ?? 0) < 4)
  while (s.goals.filter((g) => !g.done).length < ACTIVE && k < LADDER.length) s.goals.push({ ...LADDER[k], id: k++, done: false })

  const share = e.pixels / w.landCount
  e.peak = Math.max(e.peak, share)
  let r = e.rank
  while (r + 1 < RANKS.length && share >= RANKS[r + 1].share) r++
  if (r > e.rank) {
    e.rank = r
    e.gold += RANKS[r].reward
    pushEvent(s, 'rank', id, -1, r)
  }
}

