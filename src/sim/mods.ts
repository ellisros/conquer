/**
 * Every bonus in the game (research, traits, policies, buildings, world events, match rules) is a
 * set of these numbers, added together. The UI builds its descriptions from the same data.
 */
export const MODS = {
  pop: ['maximum population', 1],
  growth: ['population growth', 1],
  city: ['people per city', 1],
  train: ['troop training', 1],
  tax: ['taxes', 1],
  factory: ['factory output', 1],
  trade: ['trade income', 1],
  speed: ['conquest speed', 1],
  settle: ['speed into free land', 1],
  cost: ['losses when attacking', -1],
  guard: ['losses of anyone attacking you', 1],
  kill: ['enemy soldiers killed', 1],
  sail: ['boat speed', 1],
  build: ['building costs', -1],
  hire: ['mercenary costs', -1],
  rocket: ['missile costs', -1],
  reload: ['silo reload time', -1],
  blast: ['blast radius', 1],
  dodge: ['missiles slipping past air defence', 1],
  sam: ['air defence accuracy', 1],
  reach: ['range of posts and air defence', 1],
  post: ['defence post strength', 1],
  study: ['research speed', 1],
  loot: ['plunder from fallen countries', 1],
  ops: ['spy success', 1],
  rail: ['rail link bonus', 1],
  /* these start at zero instead of 100% */
  heal: ['of fallen attackers recover', 1],
  interest: ['interest on your treasury per minute', 1],
  boats: ['troop boats', 1],
} as const satisfies Record<string, readonly [string, 1 | -1]>

export type Mod = keyof typeof MODS
export type Mods = Record<Mod, number>
export type Fx = Partial<Mods>

const FROM_ZERO = new Set<Mod>(['heal', 'interest', 'boats'])
const KEYS = Object.keys(MODS) as Mod[]

export const baseMods = () => Object.fromEntries(KEYS.map((k) => [k, FROM_ZERO.has(k) ? 0 : 1])) as Mods

/** Sums effects onto the base; multipliers never drop under 0.2. */
export function sumMods(parts: { fx: Fx; n?: number }[]): Mods {
  const m = baseMods()
  for (const { fx, n = 1 } of parts) for (const k in fx) m[k as Mod] += fx[k as Mod]! * n
  for (const k of KEYS) m[k] = Math.max(FROM_ZERO.has(k) ? 0 : 0.2, m[k])
  return m
}

/** Effects as readable lines; `good` says whether the line helps you. */
export function fxLines(fx: Fx, n = 1): { text: string; good: boolean }[] {
  return (Object.keys(fx) as Mod[]).map((k) => {
    const v = fx[k]! * n
    const amount = k === 'boats' ? `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10}` : `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v) * 1000) / 10}%`
    return { text: `${amount} ${MODS[k][0]}`, good: v * MODS[k][1] > 0 }
  })
}
