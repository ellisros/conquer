import type { Fx } from './mods'
import type { MatchConfig } from './types'

/** Content tables. Everything here is live: effects are applied by nation.ts, happenings.ts and modes.ts. */

// ---- research ---------------------------------------------------------------

export interface Tech { id: string; name: string; branch: string; tier: number; fx: Fx }

const BRANCHES: Record<string, [string, Fx][]> = {
  Economy: [
    ['Coinage', { tax: 0.08 }], ['Accounting', { tax: 0.08, build: -0.04 }], ['Banking', { interest: 0.02 }], ['Assembly Lines', { factory: 0.35 }],
    ['Stock Exchange', { tax: 0.12, interest: 0.015 }], ['Automation', { factory: 0.5, build: -0.08 }], ['Digital Economy', { tax: 0.25, trade: 0.2 }],
  ],
  Society: [
    ['Irrigation', { pop: 0.06 }], ['Sanitation', { growth: 0.25 }], ['Public Schools', { study: 0.2 }], ['Urban Planning', { city: 0.25 }],
    ['Vaccines', { growth: 0.35, pop: 0.06 }], ['Green Revolution', { pop: 0.14 }], ['Megacities', { city: 0.5, pop: 0.08 }],
  ],
  Warfare: [
    ['Drill Manuals', { train: 0.1 }], ['Rifling', { kill: 0.12 }], ['Field Medicine', { heal: 0.08 }], ['Combined Arms', { speed: 0.1, cost: -0.05 }],
    ['Mechanised Infantry', { speed: 0.15, settle: 0.2 }], ['Smart Munitions', { cost: -0.1, kill: 0.15 }], ['Autonomous Armies', { train: 0.3, speed: 0.15 }],
  ],
  Fortification: [
    ['Palisades', { guard: 0.08 }], ['Trenches', { post: 0.25 }], ['Observation Towers', { reach: 0.12 }], ['Reinforced Concrete', { guard: 0.12 }],
    ['Anti-Air Doctrine', { sam: 0.2, reach: 0.08 }], ['Bunker Network', { guard: 0.15, post: 0.3 }], ['Missile Shield', { sam: 0.4, reach: 0.15 }],
  ],
  Navy: [
    ['Navigation', { sail: 0.2 }], ['Merchant Fleet', { trade: 0.2 }], ['Troop Transports', { boats: 1 }], ['Containers', { trade: 0.35 }],
    ['Amphibious Doctrine', { sail: 0.3, boats: 1 }], ['Deep-Water Ports', { trade: 0.4, build: -0.04 }], ['Blue-Water Navy', { boats: 2, sail: 0.3 }],
  ],
  Rocketry: [
    ['Black Powder', { rocket: -0.06 }], ['Guidance Systems', { dodge: 0.12 }], ['Solid Fuel', { reload: -0.12 }], ['Enriched Uranium', { blast: 0.1 }],
    ['Decoys', { dodge: 0.25 }], ['Rapid Launch', { reload: -0.2, rocket: -0.08 }], ['Fusion Physics', { blast: 0.2, rocket: -0.12 }],
  ],
  Intrigue: [
    ['Informants', { ops: 0.1 }], ['Propaganda', { hire: -0.12 }], ['Codebreaking', { ops: 0.12, study: 0.1 }], ['War Booty', { loot: 0.4 }],
    ['Private Armies', { hire: -0.2 }], ['Deep Cover', { ops: 0.25 }], ['Railway Timetables', { rail: 0.5 }],
  ],
}
export const TECH_COST = [200, 400, 800, 1500, 2800, 5000, 9000]
export const TECH_TIME = [20, 30, 40, 55, 70, 90, 110]
const slug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-')
export const TECHS: Tech[] = Object.entries(BRANCHES).flatMap(([branch, list]) => list.map(([name, fx], tier) => ({ id: slug(name), name, branch, tier, fx })))
export const TECH_BRANCHES = Object.keys(BRANCHES)

// ---- national traits ----------------------------------------------------------

export interface Perk { id: string; name: string; fx: Fx }
const perks = (o: Record<string, Fx>): Perk[] => Object.entries(o).map(([name, fx]) => ({ id: slug(name), name, fx }))

/** Picked at setup; every rival rolls one too. */
export const TRAITS: Perk[] = perks({
  'Merchant Republic': { trade: 0.4, tax: 0.05, train: -0.08 },
  'Warrior Society': { train: 0.18, kill: 0.1, tax: -0.12 },
  'Island Nation': { boats: 2, sail: 0.35, settle: -0.08 },
  'Mountain Folk': { guard: 0.2, speed: -0.08 },
  'Nomads': { settle: 0.35, city: -0.15 },
  'Scholars': { study: 0.4, train: -0.08 },
  'Industrialists': { factory: 0.5, growth: -0.1 },
  'Farmers': { pop: 0.12, kill: -0.08 },
  'City Builders': { city: 0.35, settle: -0.08 },
  'Blitzkrieg Doctrine': { speed: 0.18, guard: -0.12 },
  'Iron Discipline': { cost: -0.1, growth: -0.12 },
  'Engineers': { build: -0.15, train: -0.06 },
  'Spymasters': { ops: 0.35, guard: -0.05 },
  'Rocket Scientists': { rocket: -0.2, reload: -0.15, tax: -0.08 },
  'Railway Barons': { rail: 0.8, trade: -0.1 },
  'Mercenary Kings': { hire: -0.35, train: -0.1 },
  'Raiders': { loot: 0.8, heal: 0.05, tax: -0.08 },
  'Pacifists': { growth: 0.3, tax: 0.1, speed: -0.15 },
  'Zealots': { cost: -0.08, kill: 0.12, study: -0.25 },
  'Bankers': { interest: 0.03, kill: -0.06 },
  'Shield Bearers': { post: 0.5, reach: 0.12, speed: -0.06 },
  'Sky Watchers': { sam: 0.4, reach: 0.15, trade: -0.1 },
  'Survivors': { heal: 0.12, growth: 0.1, factory: -0.2 },
  'Golden Throne': { tax: 0.18, build: 0.1 },
})

// ---- policies -------------------------------------------------------------------

/** Switched freely in a match; slots grow with rank. */
export const POLICIES: Perk[] = perks({
  'Conscription': { train: 0.3, tax: -0.15 },
  'Free Trade': { trade: 0.35, guard: -0.06 },
  'War Economy': { build: -0.12, train: 0.1, growth: -0.2 },
  'Welfare State': { growth: 0.45, tax: -0.08 },
  'Heavy Taxes': { tax: 0.22, growth: -0.3 },
  'Scorched Earth': { guard: 0.2, tax: -0.1 },
  'Total War': { speed: 0.18, kill: 0.1, tax: -0.2 },
  'Frontier Grants': { settle: 0.35, build: 0.05 },
  'Academic Freedom': { study: 0.4, ops: -0.15 },
  'Martial Law': { guard: 0.12, ops: 0.15, growth: -0.2 },
  'Public Works': { build: -0.18, tax: -0.05 },
  'Austerity': { interest: 0.03, pop: -0.05 },
  'Naval Tradition': { boats: 2, sail: 0.2, speed: -0.05 },
  'Arms Industry': { rocket: -0.18, reload: -0.1, pop: -0.04 },
  'Field Hospitals': { heal: 0.12, tax: -0.08 },
  'Foreign Legion': { hire: -0.3, train: -0.08 },
})

// ---- spy operations ----------------------------------------------------------------

export interface Op { id: string; name: string; text: string; cost: number; odds: number; wait: number }
export const OPS: Op[] = [
  { id: 'steal', name: 'Rob the treasury', text: 'Steal 20% of their gold.', cost: 150, odds: 0.6, wait: 40 },
  { id: 'sabotage', name: 'Sabotage', text: 'Blow up one of their buildings, the costliest type first.', cost: 350, odds: 0.55, wait: 50 },
  { id: 'unrest', name: 'Incite unrest', text: '8% of their people leave and taxes fall 25% for 40 s.', cost: 250, odds: 0.6, wait: 60 },
  { id: 'blueprints', name: 'Steal blueprints', text: 'Copy a technology they know and you can use next.', cost: 500, odds: 0.5, wait: 70 },
  { id: 'poison', name: 'Poison supplies', text: 'Their troop training halves for 45 s.', cost: 200, odds: 0.65, wait: 50 },
  { id: 'defect', name: 'Bribe defectors', text: '8% of their army deserts to you.', cost: 400, odds: 0.5, wait: 60 },
  { id: 'counterfeit', name: 'Counterfeit money', text: 'Their taxes fall 40% for 45 s.', cost: 300, odds: 0.6, wait: 60 },
  { id: 'decapitate', name: 'Strike the generals', text: 'All their marching armies lose 40% of their troops.', cost: 600, odds: 0.45, wait: 80 },
  { id: 'blackout', name: 'Cut the power', text: 'Every building they own stops working for 20 s.', cost: 700, odds: 0.45, wait: 90 },
  { id: 'plans', name: 'Leak war plans', text: 'Attackers take their land 25% cheaper for 60 s.', cost: 350, odds: 0.55, wait: 70 },
  { id: 'flag', name: 'False flag', text: 'Their strongest neighbour attacks them.', cost: 800, odds: 0.45, wait: 100 },
  { id: 'embezzle', name: 'Corrupt officials', text: 'Their building costs rise 50% for 90 s.', cost: 200, odds: 0.65, wait: 60 },
]

// ---- world events ---------------------------------------------------------------------

export type Who = 'all' | 'one' | 'leader' | 'weak' | 'coastal' | 'warring' | 'peaceful'
export interface Happening { id: string; name: string; text: string; who: Who; good: boolean; fx?: Fx; secs?: number; gold?: number; pop?: number; troops?: number; special?: 'meteor' | 'rebels' | 'quake' | 'windfall' | 'eureka' }
export const HAPPENINGS: Happening[] = [
  { id: 'harvest', name: 'Bumper harvest', text: 'Granaries overflow.', who: 'all', good: true, fx: { growth: 0.6 }, secs: 50 },
  { id: 'boom', name: 'Baby boom', text: 'Cradles everywhere.', who: 'one', good: true, pop: 0.12 },
  { id: 'gold-rush', name: 'Gold rush', text: 'Prospectors strike it rich.', who: 'one', good: true, gold: 900 },
  { id: 'plague', name: 'Plague', text: 'Sickness sweeps the land.', who: 'one', good: false, pop: -0.18 },
  { id: 'pandemic', name: 'Pandemic', text: 'Nobody is spared.', who: 'all', good: false, pop: -0.06, fx: { growth: -0.4 }, secs: 40 },
  { id: 'crash', name: 'Market crash', text: 'Fortunes vanish overnight.', who: 'all', good: false, fx: { tax: -0.3, trade: -0.3 }, secs: 45 },
  { id: 'bull', name: 'Bull market', text: 'Everyone is buying.', who: 'all', good: true, fx: { tax: 0.3, trade: 0.3 }, secs: 45 },
  { id: 'storms', name: 'Storm season', text: 'The seas turn rough.', who: 'coastal', good: false, fx: { sail: -0.4, trade: -0.3 }, secs: 60 },
  { id: 'calm-seas', name: 'Calm seas', text: 'Fair winds for every captain.', who: 'coastal', good: true, fx: { sail: 0.4, trade: 0.4 }, secs: 60 },
  { id: 'meteor', name: 'Meteor strike', text: 'It came out of a clear sky.', who: 'one', good: false, special: 'meteor' },
  { id: 'rebels', name: 'Rebellion', text: 'A province declares independence.', who: 'leader', good: false, special: 'rebels' },
  { id: 'quake', name: 'Earthquake', text: 'Buildings crumble.', who: 'one', good: false, special: 'quake' },
  { id: 'windfall', name: 'Foreign aid', text: 'The world pities the small.', who: 'weak', good: true, special: 'windfall' },
  { id: 'eureka', name: 'Scientific breakthrough', text: 'Eureka!', who: 'one', good: true, special: 'eureka' },
  { id: 'golden-age', name: 'Golden age', text: 'Poets will write of this.', who: 'one', good: true, fx: { tax: 0.3, growth: 0.3, study: 0.4 }, secs: 80 },
  { id: 'dark-age', name: 'Dark age', text: 'The libraries burn.', who: 'one', good: false, fx: { study: -0.5, tax: -0.15 }, secs: 80 },
  { id: 'fervour', name: 'Patriotic fervour', text: 'Volunteers queue round the block.', who: 'warring', good: true, fx: { train: 0.4 }, secs: 50 },
  { id: 'fatigue', name: 'War fatigue', text: 'Soldiers want to go home.', who: 'warring', good: false, fx: { speed: -0.2, train: -0.2 }, secs: 50 },
  { id: 'dividend', name: 'Peace dividend', text: 'Quiet borders pay off.', who: 'peaceful', good: true, gold: 350, fx: { tax: 0.15 }, secs: 50 },
  { id: 'corruption', name: 'Corruption scandal', text: 'Where did the money go?', who: 'leader', good: false, fx: { tax: -0.3, build: 0.2 }, secs: 70 },
  { id: 'overreach', name: 'Imperial overreach', text: 'Too much border, too few guards.', who: 'leader', good: false, fx: { guard: -0.2 }, secs: 70 },
  { id: 'underdog', name: 'Underdog spirit', text: 'They have nothing to lose.', who: 'weak', good: true, fx: { guard: 0.35, train: 0.35 }, secs: 80 },
  { id: 'winter', name: 'Harsh winter', text: 'Armies freeze in their tents.', who: 'all', good: false, fx: { speed: -0.25, settle: -0.25 }, secs: 40 },
  { id: 'spring', name: 'Campaign season', text: 'Roads are dry and armies march.', who: 'all', good: true, fx: { speed: 0.25 }, secs: 40 },
  { id: 'deserters', name: 'Mass desertion', text: 'The barracks are half empty.', who: 'one', good: false, troops: -0.2 },
  { id: 'veterans', name: 'Veterans return', text: 'Old soldiers take up arms again.', who: 'one', good: true, troops: 0.2 },
  { id: 'surplus', name: 'Cheap steel', text: 'Builders rejoice.', who: 'all', good: true, fx: { build: -0.2 }, secs: 50 },
  { id: 'shortage', name: 'Material shortage', text: 'Every brick costs double. Nearly.', who: 'all', good: false, fx: { build: 0.3 }, secs: 45 },
  { id: 'spy-ring', name: 'Spy ring exposed', text: 'Agents are rounded up.', who: 'one', good: false, fx: { ops: -0.4, guard: -0.05 }, secs: 90 },
  { id: 'solar', name: 'Solar storm', text: 'Radar screens fill with snow.', who: 'all', good: false, fx: { sam: -0.4, dodge: 0.2 }, secs: 60 },
]

// ---- match rules --------------------------------------------------------------------------

export type Rule = 'noMissiles' | 'noNukes' | 'noBoats' | 'noPeace' | 'noEvents' | 'manyEvents' | 'noPockets' | 'rich' | 'bigStart' | 'noTech' | 'noSpies' | 'fort'
export interface Mutator { id: string; name: string; text?: string; fx?: Fx; /** only the player / only rivals */ side?: 'me' | 'them'; rule?: Rule }
export const MUTATORS: Mutator[] = [
  { id: 'lightning', name: 'Lightning war', fx: { speed: 0.5 } },
  { id: 'slog', name: 'War of attrition', fx: { speed: -0.3, guard: 0.3 } },
  { id: 'castles', name: 'Age of castles', fx: { guard: 0.5, post: 0.5 } },
  { id: 'glass', name: 'Glass borders', fx: { guard: -0.4 } },
  { id: 'bloodbath', name: 'Bloodbath', fx: { kill: 0.8, cost: 0.3 } },
  { id: 'population', name: 'Population boom', fx: { pop: 0.4, growth: 0.5 } },
  { id: 'famine', name: 'Famine', fx: { pop: -0.25, growth: -0.4 } },
  { id: 'rich', name: 'Old money', text: 'Everyone starts with 3,000 extra gold', rule: 'rich' },
  { id: 'gilded', name: 'Gilded age', fx: { tax: 0.6, trade: 0.4 } },
  { id: 'depression', name: 'Great depression', fx: { tax: -0.35, trade: -0.3 } },
  { id: 'discount', name: 'Building boom', fx: { build: -0.4 } },
  { id: 'enlightened', name: 'Enlightenment', fx: { study: 1 } },
  { id: 'ignorant', name: 'Lost knowledge', text: 'Research is disabled for everyone', rule: 'noTech' },
  { id: 'sailors', name: 'Age of sail', fx: { boats: 3, sail: 0.6 } },
  { id: 'landlocked', name: 'Landlocked', text: 'No troop boats', rule: 'noBoats' },
  { id: 'conventional', name: 'Test ban', text: 'Weapons that burn land are banned', rule: 'noNukes' },
  { id: 'disarmed', name: 'Disarmament', text: 'No missiles of any kind', rule: 'noMissiles' },
  { id: 'doomsday', name: 'Doomsday', fx: { rocket: -0.6, reload: -0.5, blast: 0.3 } },
  { id: 'iron-dome', name: 'Closed skies', fx: { sam: 0.5, reach: 0.4 } },
  { id: 'no-mercy', name: 'No mercy', text: 'No treaties or alliances', rule: 'noPeace' },
  { id: 'chaos', name: 'Interesting times', text: 'World events come three times as often', rule: 'manyEvents' },
  { id: 'quiet', name: 'Quiet world', text: 'No world events', rule: 'noEvents' },
  { id: 'honest', name: 'Gentlemen', text: 'Spy operations are disabled', rule: 'noSpies' },
  { id: 'open', name: 'Open order', text: 'Encircled land does not surrender', rule: 'noPockets' },
  { id: 'head-start', name: 'Head start', text: 'Everyone begins with a bigger territory', rule: 'bigStart' },
  { id: 'fortified', name: 'Fortified capitals', text: 'Every capital starts with a defence post', rule: 'fort' },
  { id: 'chosen', name: 'Chosen one', fx: { tax: 0.25, train: 0.25, guard: 0.15 }, side: 'me' },
  { id: 'underdog', name: 'Underdog', fx: { tax: -0.2, train: -0.2 }, side: 'me' },
  { id: 'rivals', name: 'Stronger rivals', fx: { tax: 0.25, train: 0.2, speed: 0.1 }, side: 'them' },
  { id: 'sleepy', name: 'Sleepy rivals', fx: { train: -0.25, speed: -0.15 }, side: 'them' },
]

// ---- modes, scenarios -------------------------------------------------------------------------

export type ModeId = 'classic' | 'blitz' | 'domination' | 'timed' | 'hill' | 'survival' | 'kingslayer'
export interface Mode { id: ModeId; name: string; text: string; /** land share that wins, if any */ share?: number; /** match length in seconds */ limit?: number }
export const MODES: Mode[] = [
  { id: 'classic', name: 'Classic', text: 'Hold 40% of the land.', share: 0.4 },
  { id: 'blitz', name: 'Blitz', text: 'First to 20% of the land.', share: 0.2 },
  { id: 'domination', name: 'Domination', text: 'Hold 65% of the land.', share: 0.65 },
  { id: 'timed', name: 'Ten minutes', text: 'Largest country after 10 minutes wins.', limit: 600 },
  { id: 'hill', name: 'King of the hill', text: 'Hold most of the marked zone for two minutes in total.', share: 0.6 },
  { id: 'survival', name: 'Survival', text: 'Every rival wants you gone. Stay alive for 12 minutes.', limit: 720 },
  { id: 'kingslayer', name: 'Kingslayer', text: 'Destroy 12 countries before anyone else does.', share: 0.6 },
]
export const HILL_TIME = 120
export const KINGSLAYER_KILLS = 12

export interface Scenario { id: string; name: string; text: string; config: Partial<MatchConfig> }
export const SCENARIOS: Scenario[] = [
  { id: 'first-steps', name: 'First steps', text: 'A gentle world to learn in.', config: { worldId: 'europe', aiCount: 25, difficulty: 'easy', mutators: ['chosen', 'quiet'] } },
  { id: 'powder-keg', name: 'Powder keg', text: 'Europe, packed tight, armies everywhere.', config: { worldId: 'europe', aiCount: 90, difficulty: 'normal', mutators: ['lightning', 'glass'] } },
  { id: 'island-hopper', name: 'Island hopper', text: 'A thousand beaches to storm.', config: { worldId: 'archipelago', aiCount: 60, difficulty: 'normal', trait: 'island-nation', mutators: ['sailors'] } },
  { id: 'cold-war', name: 'Cold war', text: 'Few rivals, many missiles.', config: { worldId: 'twin', aiCount: 12, difficulty: 'hard', mutators: ['rich', 'doomsday'] } },
  { id: 'last-stand', name: 'Last stand', text: 'Twelve minutes. Everyone against you.', config: { worldId: 'pangaea', aiCount: 60, difficulty: 'hard', mode: 'survival', mutators: ['castles'] } },
  { id: 'space-race', name: 'Space race', text: 'Research decides everything.', config: { worldId: 'north-america', aiCount: 40, difficulty: 'normal', trait: 'scholars', mutators: ['enlightened', 'rich'] } },
  { id: 'hill-fort', name: 'Hill fort', text: 'One zone. Everybody wants it.', config: { worldId: 'pangaea', aiCount: 50, difficulty: 'normal', mode: 'hill' } },
  { id: 'speed-chess', name: 'Speed chess', text: 'First to a fifth of the world.', config: { worldId: 'earth', aiCount: 100, difficulty: 'normal', mode: 'blitz', mutators: ['lightning'] } },
  { id: 'dark-ages', name: 'The dark ages', text: 'No science, no missiles, high walls.', config: { worldId: 'europe', aiCount: 60, difficulty: 'normal', mutators: ['ignorant', 'disarmed', 'castles'] } },
  { id: 'gold-coast', name: 'Gold coast', text: 'Trade your way to the top.', config: { worldId: 'fjords', aiCount: 60, difficulty: 'normal', trait: 'merchant-republic', mutators: ['gilded'] } },
  { id: 'crowded', name: 'Standing room only', text: 'Two hundred rivals on one Earth.', config: { worldId: 'earth', aiCount: 200, difficulty: 'normal' } },
  { id: 'giants', name: 'Clash of giants', text: 'Nine rivals with room to grow huge.', config: { worldId: 'asia', aiCount: 9, difficulty: 'expert', mutators: ['head-start', 'population'] } },
  { id: 'apocalypse', name: 'Apocalypse now', text: 'Cheap bombs, bad luck, no peace.', config: { worldId: 'earth', aiCount: 120, difficulty: 'hard', mutators: ['doomsday', 'chaos', 'no-mercy'] } },
  { id: 'ring-world', name: 'Around the lake', text: 'One ring of land, two neighbours, no centre.', config: { worldId: 'ring', aiCount: 40, difficulty: 'normal' } },
  { id: 'headhunter', name: 'Headhunter', text: 'Twelve crowns. Take them first.', config: { worldId: 'asia', aiCount: 80, difficulty: 'normal', mode: 'kingslayer', trait: 'raiders' } },
  { id: 'iron-man', name: 'Iron man', text: 'Expert rivals, a poor start, no friends.', config: { worldId: 'earth', aiCount: 150, difficulty: 'expert', mutators: ['underdog', 'rivals', 'no-mercy'] } },
]

/** The same match for everyone on a given day (UTC). */
export function dailyConfig(day: string): Partial<MatchConfig> {
  let h = 2166136261
  for (const c of day) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  const roll = <T,>(list: readonly T[]): T => { h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; return list[h % list.length] }
  const a = roll(MUTATORS), b = roll(MUTATORS)
  return {
    worldId: roll(['earth', 'europe', 'north-america', 'asia', 'pangaea', 'archipelago', 'ring', 'fjords']),
    seed: h, mode: roll(MODES).id, difficulty: roll(['normal', 'normal', 'hard'] as const), aiCount: roll([40, 60, 80, 100]),
    trait: roll(TRAITS).id, mutators: a === b ? [a.id] : [a.id, b.id],
  }
}

export const PLAYER_COLORS = ['#5b4dff', '#e5484d', '#f2a33c', '#e8d44d', '#3fb950', '#1fb6a6', '#2f9bff', '#c04df0', '#ff5fa2', '#8a5a3c', '#f4f1e8', '#2a2d38', '#ff7a45', '#9be15d', '#6ad7ff', '#b39bff']
