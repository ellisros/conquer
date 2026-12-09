import { generateWorld } from './generate'
import type { World, WorldRaw } from './types'
import { buildFromRaw } from './world'

export interface MapInfo {
  id: string
  name: string
  blurb: string
}

export const MAPS: MapInfo[] = [
  { id: 'earth', name: 'Earth', blurb: '2064×1090 real coastlines' },
  { id: 'europe', name: 'Europe', blurb: 'Crowded, coastal, close fronts' },
  { id: 'north-america', name: 'North America', blurb: 'Big plains, Caribbean islands' },
  { id: 'asia', name: 'Asia', blurb: 'Giants and island chains' },
  { id: 'random', name: 'Random World', blurb: 'A new planet every match' },
]

const loaders: Record<string, () => Promise<{ default: WorldRaw }>> = {
  earth: () => import('../data/worlds/earth.json'),
  europe: () => import('../data/worlds/europe.json'),
  'north-america': () => import('../data/worlds/north-america.json'),
  asia: () => import('../data/worlds/asia.json'),
}

const cache = new Map<string, World>()

/** `seed` only matters for the random world. */
export async function loadWorld(id: string, seed = 1): Promise<World> {
  if (id === 'random') return generateWorld(seed)
  const hit = cache.get(id)
  if (hit) return hit
  const load = loaders[id]
  if (!load) throw new Error(`Unknown world ${id}`)
  const w = buildFromRaw((await load()).default)
  cache.set(id, w)
  return w
}
