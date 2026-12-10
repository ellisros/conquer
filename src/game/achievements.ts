import type { Empire, GameState } from '../sim/types'

/** Career achievements, kept across matches in localStorage. */

/** What a check can see: the player's empire, the match, per-match tallies and career totals. */
export interface AchCtx {
  e: Empire
  s: GameState
  /** world land pixels */
  land: number
  /** per-match counters kept by the game from events and player actions */
  t: Record<string, number>
  career: Career
  speed: number
  troopPct: number
}

export interface Achievement {
  id: string
  name: string
  text: string
  cat: string
  /** polled about once a second; achievements without one unlock from game events */
  check?: (c: AchCtx) => boolean
}

const fmt = (n: number) => (n >= 1e6 ? `${n / 1e6}M` : n >= 1000 ? `${n / 1000}k` : `${n}`)
const won = (c: AchCtx) => c.s.over && c.s.winner === c.e.id
const tl = (c: AchCtx, k: string) => c.t[k] ?? 0

/** One achievement per threshold, named in rising order. */
function tier(cat: string, id: string, names: string[], at: number[], text: (n: number) => string, value: (c: AchCtx) => number): Achievement[] {
  return at.map((n, i) => ({ id: `${id}-${n}`, name: names[i], text: text(n), cat, check: (c) => value(c) >= n }))
}

const pct = (n: number) => `${n}%`
const share = (c: AchCtx) => (c.e.pixels / c.land) * 100
const count = (type: keyof Empire['counts']) => (c: AchCtx) => c.e.counts[type]

const ORIGINAL: Achievement[] = [
  { id: 'first-blood', name: 'First Blood', text: 'Destroy a country', cat: 'War' },
  { id: 'encircle', name: 'Pincer Movement', text: 'Collapse an encircled pocket of 200+ px', cat: 'War' },
  { id: 'admiral', name: 'Admiral', text: 'Land a boat invasion', cat: 'Navy' },
  { id: 'tycoon', name: 'Tycoon', text: 'Earn 5,000 gold from trade in one match', cat: 'Economy' },
  { id: 'empire', name: 'Empire Builder', text: 'Reach the Empire rank', cat: 'Land' },
  { id: 'warlord', name: 'Warlord', text: 'Destroy 10 countries in one match', cat: 'War' },
  { id: 'conqueror', name: 'Conqueror', text: 'Win a match', cat: 'Victory' },
  { id: 'nuke', name: 'Now I Am Become Death', text: 'Detonate a hydrogen bomb', cat: 'Missiles' },
  { id: 'shield', name: 'Iron Dome', text: 'Shoot down 5 missiles in one match', cat: 'Missiles' },
  { id: 'blitz', name: 'Blitzkrieg', text: 'Win in under 15 minutes of game time', cat: 'Victory' },
  { id: 'hard', name: 'Iron Will', text: 'Win on Hard or Expert', cat: 'Victory' },
  { id: 'expert', name: 'Legend', text: 'Win on Expert', cat: 'Victory' },
]

const MAP_NAMES: [string, string, string][] = [
  ['earth', 'Earth', 'Ruler of the Blue Marble'],
  ['europe', 'Europe', 'Old World Order'],
  ['north-america', 'North America', 'Manifest Destiny'],
  ['asia', 'Asia', 'Mandate of Heaven'],
  ['random', 'a Random World', 'Strange New Worlds'],
]

const ONE_OFFS: Achievement[] = [
  { id: 'full-send', name: 'Full Send', text: 'Attack with 100% of your army', cat: 'Fun', check: (c) => tl(c, 'fullSend') > 0 },
  { id: 'speed-demon', name: 'Speed Demon', text: 'Play at 8× speed', cat: 'Fun', check: (c) => c.speed >= 8 && !c.s.over },
  { id: 'land-rush', name: 'Land Rush', text: 'Hold 2,000 px within 2 minutes', cat: 'Fun', check: (c) => c.s.time < 120 && c.e.pixels >= 2000 },
  { id: 'speedrunner', name: 'Speedrunner', text: 'Hold 10,000 px within 5 minutes', cat: 'Fun', check: (c) => c.s.time < 300 && c.e.pixels >= 10000 },
  { id: 'comeback', name: 'Comeback Kid', text: 'Drop below 100 px, then grow back to 3,000', cat: 'Fun', check: (c) => tl(c, 'low') > 0 && tl(c, 'low') < 100 && c.e.pixels >= 3000 },
  { id: 'untouchable', name: 'Untouchable', text: 'Go 10 minutes without being attacked', cat: 'Fun', check: (c) => c.s.time >= 600 && !tl(c, 'hitBy') },
  { id: 'hoarder', name: 'Dragon Hoard', text: 'Sit on 50,000 gold', cat: 'Fun', check: (c) => c.e.gold >= 50000 },
  { id: 'broke', name: 'Easy Come, Easy Go', text: 'Go from 10,000 gold to under 10', cat: 'Fun', check: (c) => tl(c, 'peakGold') >= 10000 && c.e.gold < 10 },
  { id: 'army-of-none', name: 'Army of None', text: 'Hold 5,000 px with fewer than 10 troops at home', cat: 'Fun', check: (c) => c.e.pixels >= 5000 && c.e.troops < 10 },
  { id: 'glass-cannon', name: 'Glass Cannon', text: 'Field 50,000 troops without a single defence post', cat: 'Fun', check: (c) => c.e.troops >= 50000 && !c.e.counts.post },
  { id: 'turtle-power', name: 'Turtle Power', text: 'Own 10 defence posts', cat: 'Fun', check: (c) => c.e.counts.post >= 10 },
  { id: 'doomsday', name: 'Doomsday Clock', text: 'Have 3 of your missiles in the air at once', cat: 'Missiles', check: (c) => c.s.missiles.filter((m) => m.owner === c.e.id).length >= 3 },
  { id: 'shelter', name: 'Fallout Shelter', text: 'Survive a bomb on your own land', cat: 'Missiles', check: (c) => tl(c, 'bombed') > 0 && c.e.alive },
  { id: 'peacekeeper', name: 'Peacekeeper', text: 'Hold 3 peace treaties at once', cat: 'Diplomacy', check: (c) => c.s.pacts.filter((p) => p.a === c.e.id || p.b === c.e.id).length >= 3 },
  { id: 'diplomat', name: 'Olive Branch', text: 'Accept a peace offer', cat: 'Diplomacy', check: (c) => tl(c, 'accepted') > 0 },
  { id: 'cold-shoulder', name: 'Cold Shoulder', text: 'Decline 5 peace offers in one match', cat: 'Diplomacy', check: (c) => tl(c, 'declined') >= 5 },
  { id: 'stabbed', name: 'Et Tu?', text: 'Be betrayed by a treaty partner', cat: 'Diplomacy', check: (c) => tl(c, 'betrayed') > 0 },
  { id: 'exterminator', name: 'Exterminator', text: 'Destroy 3 countries within 60 seconds', cat: 'War', check: (c) => tl(c, 'killBurst') >= 3 },
  { id: 'overkill', name: 'Overkill', text: 'Burn 2,000 px with a single bomb', cat: 'Missiles', check: (c) => tl(c, 'bestBlast') >= 2000 },
  { id: 'night-owl', name: 'Night Owl', text: 'Play a match between midnight and 4 am', cat: 'Fun', check: (c) => new Date().getHours() < 4 && c.s.time > 60 },
  { id: 'reinforce', name: 'Send More!', text: 'Reinforce a front 5 times in one match', cat: 'War', check: (c) => tl(c, 'reinforce') >= 5 },
  { id: 'multi-front', name: 'Two-Front War', text: 'Run attacks on 3 countries at once', cat: 'War', check: (c) => new Set(c.s.attacks.filter((a) => a.attacker === c.e.id && a.target >= 0).map((a) => a.target)).size >= 3 },
  { id: 'dogpiled', name: 'Everybody Hates Me', text: 'Be attacked by 3 countries at once', cat: 'War', check: (c) => new Set(c.s.attacks.filter((a) => a.target === c.e.id).map((a) => a.attacker)).size >= 3 },
  { id: 'armada', name: 'Armada', text: 'Have 4 troop boats at sea at once', cat: 'Navy', check: (c) => c.s.boats.filter((b) => b.owner === c.e.id).length >= 4 },
  { id: 'rail-hub', name: 'Grand Central', text: 'Own 20 rail links', cat: 'Economy', check: (c) => c.s.rails.filter((r) => r.owner === c.e.id).length >= 20 },
  { id: 'all-buildings', name: 'Collector', text: 'Own one of every building type', cat: 'Building', check: (c) => Object.values(c.e.counts).every((n) => n > 0) },
  { id: 'war-economy', name: 'War Economy', text: 'Set the army to its maximum share', cat: 'Fun', check: (c) => c.e.armyShare >= 0.7 },
  { id: 'pacifist-econ', name: 'Peace Dividend', text: 'Set the army to its minimum share', cat: 'Fun', check: (c) => c.e.armyShare <= 0.1 },
  { id: 'top-dog', name: 'Top Dog', text: 'Lead the leaderboard', cat: 'Land', check: (c) => c.s.time > 60 && c.s.empires.every((o) => o.pixels <= c.e.pixels) },
  { id: 'underdog', name: 'Underdog', text: 'Destroy a country that had more land than you when you attacked it', cat: 'War', check: (c) => tl(c, 'giantKill') > 0 },
  { id: 'win-no-boats', name: 'Landlubber', text: 'Win without landing a boat', cat: 'Victory', check: (c) => won(c) && !c.e.landings },
  { id: 'win-no-nukes', name: 'Clean Hands', text: 'Win without launching a missile', cat: 'Victory', check: (c) => won(c) && !c.e.launched },
  { id: 'win-nuclear', name: 'Scorched Earth', text: 'Win after launching 10+ missiles', cat: 'Victory', check: (c) => won(c) && c.e.launched >= 10 },
  { id: 'win-minimal', name: 'Minimalist', text: 'Win owning fewer than 6 buildings', cat: 'Victory', check: (c) => won(c) && Object.values(c.e.counts).reduce((a, b) => a + b, 0) < 6 },
  { id: 'win-fast', name: 'Lightning War', text: 'Win in under 10 minutes of game time', cat: 'Victory', check: (c) => won(c) && c.s.time < 600 },
  { id: 'win-slow', name: 'The Long Game', text: 'Win after an hour of game time', cat: 'Victory', check: (c) => won(c) && c.s.time >= 3600 },
  { id: 'win-untouched', name: 'Flawless', text: 'Win without ever dropping below your peak land by half', cat: 'Victory', check: (c) => won(c) && !tl(c, 'halved') },
  { id: 'win-traitor', name: 'Machiavelli', text: 'Win after breaking 3 treaties', cat: 'Victory', check: (c) => won(c) && tl(c, 'betrayals') >= 3 },
  { id: 'win-honest', name: 'Word Is Bond', text: 'Win after signing a treaty and never breaking one', cat: 'Victory', check: (c) => won(c) && tl(c, 'pacts') > 0 && !tl(c, 'betrayals') },
  { id: 'win-easy', name: 'Training Wheels', text: 'Win on Easy', cat: 'Victory', check: (c) => won(c) && c.s.config.difficulty === 'easy' },
  { id: 'win-normal', name: 'Fair Fight', text: 'Win on Normal', cat: 'Victory', check: (c) => won(c) && c.s.config.difficulty === 'normal' },
  { id: 'win-crowded', name: 'Battle Royale', text: 'Win against 150+ rivals', cat: 'Victory', check: (c) => won(c) && c.s.empires.length > 150 },
  ...MAP_NAMES.map(([id, name, title]) => ({ id: `win-map-${id}`, name: title, text: `Win on ${name}`, cat: 'Victory', check: (c: AchCtx) => won(c) && c.s.config.worldId === id })),
]

export const ACHIEVEMENTS: Achievement[] = [
  ...ORIGINAL,
  ...ONE_OFFS,
  ...tier('Land', 'land', ['Homestead', 'Village Green', 'County Seat', 'Duchy', 'Realm', 'Dominion', 'Continental', 'Hemisphere'], [1000, 2500, 5000, 10000, 25000, 50000, 100000, 200000], (n) => `Hold ${fmt(n)} px of land`, (c) => c.e.pixels),
  ...tier('Land', 'share', ['A Speck on the Map', 'Noticeable', 'Regional Power', 'Major Player', 'Heavyweight', 'One Fifth', 'Hegemon', 'Nearly There'], [1, 2, 5, 10, 15, 20, 30, 38], (n) => `Hold ${pct(n)} of the world`, share),
  ...tier('Land', 'rank', ['Province', 'Kingdom', 'Empire State', 'Great Power', 'Superpower'], [1, 2, 3, 4, 5], (n) => `Reach rank ${['', 'Province', 'Kingdom', 'Empire', 'Great Power', 'Superpower'][n]}`, (c) => c.e.rank),
  ...tier('Land', 'survive', ['Still Here', 'Hanging On', 'Veteran', 'Old Guard', 'Immortal'], [5, 10, 20, 30, 60], (n) => `Survive ${n} minutes of game time`, (c) => (c.e.alive ? c.s.time / 60 : 0)),
  ...tier('Land', 'pocket', ['Kettle', 'Cauldron', 'Encirclement Expert', 'The Great Kessel'], [2, 5, 10, 25], (n) => `Collapse ${n} encircled pockets in one match`, (c) => c.e.pockets),
  ...tier('War', 'kills', ['Double Tap', 'Hat Trick', 'High Five', 'Eight Ball', 'Fifteen Flags', 'Twenty Down', 'Thirty Thrones', 'Fifty Fallen'], [2, 3, 5, 8, 15, 20, 30, 50], (n) => `Destroy ${n} countries in one match`, (c) => c.e.kills),
  ...tier('War', 'attacks', ['Skirmisher', 'Aggressor', 'Warmonger', 'Forever War', 'War Machine'], [10, 50, 100, 250, 500], (n) => `Launch ${n} attacks in one match`, (c) => tl(c, 'attacks')),
  ...tier('War', 'held', ['Hold the Line', 'Bulwark', 'Unbreakable', 'The Wall'], [1, 5, 10, 25], (n) => `Hold off ${n} enemy attack${n > 1 ? 's' : ''} in one match`, (c) => tl(c, 'held')),
  ...tier('War', 'wars', ['Picking Fights', 'Many Enemies', 'At War With Everyone'], [3, 10, 25], (n) => `Declare war on ${n} different countries in one match`, (c) => tl(c, 'foes')),
  ...tier('Army', 'troops', ['Militia', 'Battalion', 'Brigade', 'Division', 'Corps', 'Grand Army', 'Endless Horde'], [1000, 5000, 10000, 25000, 50000, 100000, 250000], (n) => `Have ${fmt(n)} troops at once`, (c) => c.e.troops + c.e.away),
  ...tier('Army', 'pop', ['Town', 'City-State', 'Nation', 'Populous', 'Teeming Millions', 'Billion Dreams'], [10000, 50000, 100000, 250000, 500000, 1000000], (n) => `Reach a population of ${fmt(n)}`, (c) => c.e.pop),
  ...tier('Army', 'hire', ['Soldier of Fortune', 'Contractor', 'Private Military'], [1, 5, 15], (n) => `Hire mercenaries ${n} time${n > 1 ? 's' : ''} in one match`, (c) => tl(c, 'hires')),
  ...tier('Army', 'hired', ['Rented Muscle', 'Mercenary Legion'], [10000, 100000], (n) => `Hire ${fmt(n)} mercenaries in total in one match`, (c) => tl(c, 'hiredTroops')),
  ...tier('Economy', 'gold', ['Piggy Bank', 'Treasury', 'Vault', 'Fort Knox', 'Midas', 'Infinite Money'], [1000, 5000, 10000, 25000, 100000, 250000], (n) => `Hold ${fmt(n)} gold`, (c) => c.e.gold),
  ...tier('Economy', 'income', ['Side Hustle', 'Steady Earner', 'Booming', 'Money Printer', 'Economic Miracle'], [10, 25, 50, 100, 250], (n) => `Earn ${n} gold per second`, (c) => c.e.income),
  ...tier('Economy', 'trade', ['Merchant', 'Trader', 'Shipping Magnate', 'East India Company', 'Global Trade'], [500, 1000, 10000, 25000, 50000], (n) => `Earn ${fmt(n)} gold from trade in one match`, (c) => c.e.tradeGold),
  ...tier('Economy', 'rails', ['Branch Line', 'Junction', 'Rail Network', 'Iron Horse'], [3, 10, 30, 60], (n) => `Own ${n} rail links`, (c) => c.s.rails.filter((r) => r.owner === c.e.id).length),
  ...tier('Economy', 'goals', ['Go-Getter', 'On a Roll', 'Overachiever', 'Completionist', 'Taskmaster'], [1, 3, 5, 10, 15], (n) => `Complete ${n} objective${n > 1 ? 's' : ''} in one match`, (c) => tl(c, 'goals')),
  ...tier('Building', 'city', ['Suburbia', 'Metropolis', 'Urban Sprawl', 'Megalopolis', 'Planet of Cities'], [3, 5, 10, 20, 40], (n) => `Own ${n} cities`, count('city')),
  ...tier('Building', 'factory', ['Workshop', 'Industrial', 'Smokestacks', 'Industrial Revolution'], [2, 5, 10, 20], (n) => `Own ${n} factories`, count('factory')),
  ...tier('Building', 'port', ['Harbour Town', 'Naval Base', 'Thalassocracy'], [2, 5, 10], (n) => `Own ${n} ports`, count('port')),
  ...tier('Building', 'post', ['Watchtower', 'Fortified', 'Maginot', 'Great Wall'], [3, 5, 15, 25], (n) => `Own ${n} defence posts`, count('post')),
  ...tier('Building', 'barracks', ['Boot Camp', 'Drill Sergeant', 'West Point'], [2, 5, 10], (n) => `Own ${n} barracks`, count('barracks')),
  ...tier('Building', 'sam', ['Radar Blip', 'Air Shield', 'Sky Fortress'], [1, 3, 6], (n) => `Own ${n} air defence site${n > 1 ? 's' : ''}`, count('sam')),
  ...tier('Building', 'silo', ['Deterrent', 'Arsenal', 'Mutually Assured'], [1, 3, 5], (n) => `Own ${n} missile silo${n > 1 ? 's' : ''}`, count('silo')),
  ...tier('Building', 'built', ['Architect', 'Planner', 'Master Builder', 'Wonder of the World'], [10, 25, 50, 100], (n) => `Construct ${n} buildings in one match`, (c) => tl(c, 'built')),
  ...tier('Building', 'demolish', ['Wrecking Ball', 'Urban Renewal'], [1, 10], (n) => `Demolish ${n} of your own building${n > 1 ? 's' : ''}`, (c) => tl(c, 'demolished')),
  ...tier('Navy', 'landing', ['Beachhead', 'D-Day', 'Island Hopper', 'Sea Wolf'], [3, 5, 10, 25], (n) => `Land ${n} boat invasions in one match`, (c) => c.e.landings),
  ...tier('Missiles', 'launch', ['Fire in the Hole', 'Rocket Man', 'Missile Command', 'Shock and Awe', 'Apocalypse Now'], [1, 5, 10, 25, 50], (n) => `Launch ${n} missile${n > 1 ? 's' : ''} in one match`, (c) => c.e.launched),
  ...tier('Missiles', 'atom', ['Little Boy', 'Chain Reaction', 'Critical Mass'], [1, 5, 10], (n) => `Launch ${n} atom bomb${n > 1 ? 's' : ''} in one match`, (c) => tl(c, 'atoms')),
  ...tier('Missiles', 'hydrogen', ['Tsar', 'Castle Bravo', 'End Times'], [1, 3, 10], (n) => `Launch ${n} hydrogen bomb${n > 1 ? 's' : ''} in one match`, (c) => tl(c, 'hydrogens')),
  ...tier('Missiles', 'strike', ['Surgical', 'Precision Guided', 'Drone Swarm'], [1, 10, 25], (n) => `Launch ${n} missile strike${n > 1 ? 's' : ''} in one match`, (c) => tl(c, 'strikes')),
  ...tier('Missiles', 'burned', ['Scorched', 'Wasteland', 'Nuclear Winter'], [1000, 10000, 50000], (n) => `Burn ${fmt(n)} px with bombs in one match`, (c) => tl(c, 'burned')),
  ...tier('Missiles', 'intercept', ['Clean Kill', 'Flak Master', 'Star Wars'], [1, 10, 25], (n) => `Shoot down ${n} missile${n > 1 ? 's' : ''} in one match`, (c) => c.e.intercepts),
  ...tier('Diplomacy', 'pact', ['Handshake', 'Coalition', 'Alliance Network', 'United Nations'], [1, 3, 5, 10], (n) => `Sign ${n} peace treat${n > 1 ? 'ies' : 'y'} in one match`, (c) => tl(c, 'pacts')),
  ...tier('Diplomacy', 'betray', ['Backstabber', 'Serial Traitor'], [1, 3], (n) => `Break ${n} treat${n > 1 ? 'ies' : 'y'} in one match`, (c) => tl(c, 'betrayals')),
  ...tier('Career', 'matches', ['Recruit', 'Regular', 'Seasoned', 'Lifer', 'Addicted', 'Touch Grass'], [1, 5, 10, 25, 50, 100], (n) => `Start ${n} match${n > 1 ? 'es' : ''}`, (c) => c.career.matches),
  ...tier('Career', 'cwins', ['Taste of Glory', 'Repeat Champion', 'Dynasty', 'Undisputed', 'GOAT'], [2, 3, 5, 10, 25], (n) => `Win ${n} matches in total`, (c) => c.career.wins),
  ...tier('Career', 'ckills', ['Map Cleaner', 'Kingslayer', 'Nation Eater', 'Extinction Event', 'World Ender', 'The Last One'], [10, 50, 100, 250, 500, 1000], (n) => `Destroy ${n} countries in total`, (c) => c.career.kills),
  ...tier('Career', 'claunch', ['Launch Codes', 'Button Pusher', 'Nuclear Club'], [10, 50, 200], (n) => `Launch ${n} missiles in total`, (c) => c.career.launches),
]

const KEY = 'conquer.achievements.v1'
const CAREER = 'conquer.career.v1'

export interface Career { matches: number; wins: number; kills: number; launches: number }

export function career(): Career {
  const base = { matches: 0, wins: 0, kills: 0, launches: 0 }
  try { return { ...base, ...(JSON.parse(localStorage.getItem(CAREER) ?? '{}') as Partial<Career>) } } catch { return base }
}

export function addCareer(k: keyof Career, n = 1) {
  const c = career()
  c[k] += n
  try { localStorage.setItem(CAREER, JSON.stringify(c)) } catch { /* not persisted */ }
}

export function unlocked(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]) } catch { return new Set() }
}

/** Returns the achievement if this unlocks it for the first time. */
export function unlock(id: string): Achievement | null {
  const have = unlocked()
  if (have.has(id)) return null
  have.add(id)
  try { localStorage.setItem(KEY, JSON.stringify([...have])) } catch { /* not persisted */ }
  return ACHIEVEMENTS.find((a) => a.id === id) ?? null
}

/** Every polled achievement this context meets that isn't unlocked yet. */
export function due(c: AchCtx, have = unlocked()): Achievement[] {
  return ACHIEVEMENTS.filter((a) => a.check && !have.has(a.id) && a.check(c))
}
