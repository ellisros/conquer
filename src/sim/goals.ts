import type { World } from '../world/types'
import { RANKS } from './balance'
import { pushEvent } from './events'
import { hasRule } from './nation'
import type { Empire, GameState, Goal } from './types'

type Spec = Omit<Goal, 'id' | 'done' | 'doneAt'>

/** The objective ladder: early goals teach the systems, later ones push toward victory. */
const LADDER: Spec[] = [
  { kind: 'land', target: 700, reward: 150, text: 'Expand to 700 px' },
  { kind: 'build', type: 'city', target: 2, reward: 200, text: 'Own 2 cities' },
  { kind: 'build', type: 'factory', target: 1, reward: 250, text: 'Build a factory' },
  { kind: 'tech', target: 1, reward: 200, text: 'Research a technology (T)' },
  { kind: 'land', target: 2500, reward: 350, text: 'Expand to 2,500 px' },
  { kind: 'policy', target: 1, reward: 200, text: 'Adopt a policy (N)' },
  { kind: 'conquer', target: 1, reward: 500, text: 'Destroy a country' },
  { kind: 'build', type: 'port', target: 1, reward: 300, text: 'Build a port' },
  { kind: 'upgrade', target: 1, reward: 300, text: 'Upgrade a building' },
  { kind: 'pocket', target: 1, reward: 400, text: 'Encircle a pocket of land' },
  { kind: 'boat', target: 1, reward: 450, text: 'Land a boat invasion' },
  { kind: 'land', target: 8000, reward: 700, text: 'Expand to 8,000 px' },
  { kind: 'build', type: 'barracks', target: 1, reward: 300, text: 'Build barracks' },
  { kind: 'build', type: 'university', target: 1, reward: 400, text: 'Build a university' },
  { kind: 'pop', target: 20000, reward: 500, text: 'Reach 20,000 people' },
  { kind: 'trade', target: 400, reward: 500, text: 'Earn 400 gold from trade' },
  { kind: 'build', type: 'silo', target: 1, reward: 800, text: 'Build a missile silo' },
  { kind: 'tech', target: 5, reward: 900, text: 'Know 5 technologies' },
  { kind: 'spy', target: 1, reward: 600, text: 'Pull off a spy operation (O)' },
  { kind: 'conquer', target: 3, reward: 900, text: 'Destroy 3 countries' },
  { kind: 'build', type: 'post', target: 2, reward: 400, text: 'Guard borders with 2 defence posts' },
  { kind: 'build', type: 'bank', target: 1, reward: 600, text: 'Build a bank' },
  { kind: 'share', target: 0.05, reward: 1500, text: 'Hold 5% of the world' },
  { kind: 'conquer', target: 6, reward: 1800, text: 'Destroy 6 countries' },
  { kind: 'ally', target: 1, reward: 1500, text: 'Win an ally' },
  { kind: 'launch', target: 1, reward: 1200, text: 'Launch a missile' },
  { kind: 'army', target: 20000, reward: 2000, text: 'Field 20,000 troops' },
  { kind: 'share', target: 0.12, reward: 3000, text: 'Hold 12% of the world' },
  { kind: 'build', type: 'fortress', target: 2, reward: 1500, text: 'Build 2 fortresses' },
  { kind: 'trade', target: 4000, reward: 2500, text: 'Earn 4,000 gold from trade' },
  { kind: 'conquer', target: 12, reward: 4000, text: 'Destroy 12 countries' },
  { kind: 'share', target: 0.25, reward: 6000, text: 'Hold 25% of the world' },
  { kind: 'tech', target: 12, reward: 4000, text: 'Know 12 technologies' },
  { kind: 'upgrade', target: 10, reward: 4000, text: 'Upgrade buildings 10 times' },
  { kind: 'conquer', target: 20, reward: 6000, text: 'Destroy 20 countries' },
  { kind: 'launch', target: 10, reward: 5000, text: 'Launch 10 missiles' },
  { kind: 'spy', target: 8, reward: 4000, text: 'Succeed with 8 spy operations' },
  { kind: 'army', target: 80000, reward: 6000, text: 'Field 80,000 troops' },
  { kind: 'trade', target: 15000, reward: 6000, text: 'Earn 15,000 gold from trade' },
  { kind: 'tech', target: 25, reward: 9000, text: 'Know 25 technologies' },
  { kind: 'share', target: 0.35, reward: 9000, text: 'Hold 35% of the world' },
  { kind: 'conquer', target: 35, reward: 9000, text: 'Destroy 35 countries' },
  { kind: 'share', target: 0.5, reward: 12000, text: 'Hold half the world' },
]
/** Two lanes, so ignoring research or spies never holds up the conquest goals: how many of each show at once. */
const ACTIVE = [3, 1]
const NATION = new Set<Goal['kind']>(['tech', 'upgrade', 'policy', 'spy', 'ally', 'launch', 'pop', 'army'])
const lane = (g: Pick<Goal, 'kind' | 'type'>) => (NATION.has(g.kind) || g.type === 'university' || g.type === 'bank' || g.type === 'fortress' ? 1 : 0)

export function goalValue(g: Goal, e: Empire, w: World, s: GameState): number {
  switch (g.kind) {
    case 'land': return e.pixels
    case 'build': return e.counts[g.type!]
    case 'conquer': return e.kills
    case 'trade': return e.tradeGold
    case 'share': return e.pixels / w.landCount
    case 'boat': return e.landings
    case 'pocket': return e.pockets
    case 'tech': return e.techs.length
    case 'upgrade': return e.upgrades
    case 'policy': return e.policies.length
    case 'spy': return e.opsWon
    case 'ally': return s.pacts.filter((p) => p.ally && (p.a === e.id || p.b === e.id)).length
    case 'launch': return e.launched
    case 'pop': return e.pop
    case 'army': return e.troops + e.away
  }
}

export function initGoals(s: GameState) {
  s.goals = []
  s.goalsDone = 0
  s.goalNext = [0, 0]
  refill(s)
}

function refill(s: GameState) {
  for (const l of [0, 1]) {
    let open = s.goals.filter((g) => !g.done && lane(g) === l).length
    for (; open < ACTIVE[l] && s.goalNext[l] < LADDER.length; s.goalNext[l]++) {
      const g = LADDER[s.goalNext[l]]
      if (lane(g) === l && possible(s, g)) { s.goals.push({ ...g, id: s.goalNext[l], done: false }); open++ }
    }
  }
}

/** Match rules can make a goal impossible; those are skipped. */
const possible = (s: GameState, g: Spec) =>
  !((g.kind === 'tech' && hasRule(s, 'noTech')) || (g.kind === 'spy' && hasRule(s, 'noSpies')) || (g.kind === 'ally' && hasRule(s, 'noPeace')) || (g.kind === 'boat' && hasRule(s, 'noBoats')) || (g.kind === 'pocket' && hasRule(s, 'noPockets')) || (g.kind === 'launch' && hasRule(s, 'noMissiles')))

/** Player objectives and rank-ups. Rewards are paid in gold and announced as events. */
export function stepGoals(s: GameState, w: World, id: number) {
  const e = s.empires[id]
  if (!e.alive || !e.pixels) return
  for (const g of s.goals) {
    if (g.done || goalValue(g, e, w, s) < g.target) continue
    g.done = true
    g.doneAt = s.time
    e.gold += g.reward
    s.goalsDone++
    pushEvent(s, 'goal', id, g.id, g.reward)
  }
  // Retire finished goals and pull the next ones off the ladder.
  s.goals = s.goals.filter((g) => !g.done || s.time - (g.doneAt ?? 0) < 4)
  refill(s)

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

