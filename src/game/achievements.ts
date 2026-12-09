/** Career achievements, kept across matches in localStorage. */

export interface Achievement { id: string; name: string; text: string }

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-blood', name: 'First Blood', text: 'Destroy a country' },
  { id: 'encircle', name: 'Pincer Movement', text: 'Collapse an encircled pocket of 200+ px' },
  { id: 'admiral', name: 'Admiral', text: 'Land a boat invasion' },
  { id: 'tycoon', name: 'Tycoon', text: 'Earn 5,000 gold from trade in one match' },
  { id: 'empire', name: 'Empire Builder', text: 'Reach the Empire rank' },
  { id: 'warlord', name: 'Warlord', text: 'Destroy 10 countries in one match' },
  { id: 'conqueror', name: 'Conqueror', text: 'Win a match' },
  { id: 'nuke', name: 'Now I Am Become Death', text: 'Detonate a hydrogen bomb' },
  { id: 'shield', name: 'Iron Dome', text: 'Shoot down 5 missiles in one match' },
  { id: 'blitz', name: 'Blitzkrieg', text: 'Win in under 15 minutes of game time' },
  { id: 'hard', name: 'Iron Will', text: 'Win on Hard or Expert' },
  { id: 'expert', name: 'Legend', text: 'Win on Expert' },
]

const KEY = 'conquer.achievements.v1'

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
