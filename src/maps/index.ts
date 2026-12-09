import { buildFromRaw } from './build'
import { generateWorld } from './generate'
import type { MapData, MapRaw } from './types'

export interface MapInfo {
  id: string
  name: string
  blurb: string
}

export const MAPS: MapInfo[] = [
  { id: 'earth', name: 'Earth', blurb: 'Real borders, every continent' },
  { id: 'europe', name: 'Europe', blurb: 'Dense and brutal' },
  { id: 'north-america', name: 'North America', blurb: 'Wide open, Caribbean islands' },
  { id: 'asia', name: 'Asia', blurb: 'Giants and island chains' },
  { id: 'random', name: 'Random World', blurb: 'A new planet every match' },
]

const loaders: Record<string, () => Promise<{ default: MapRaw }>> = {
  earth: () => import('../data/maps/earth.json'),
  europe: () => import('../data/maps/europe.json'),
  'north-america': () => import('../data/maps/north-america.json'),
  asia: () => import('../data/maps/asia.json'),
}

const cache = new Map<string, MapData>()

/** `seed` only matters for the random world. */
export async function loadMap(id: string, seed = 1): Promise<MapData> {
  if (id === 'random') return generateWorld(seed)
  const hit = cache.get(id)
  if (hit) return hit
  const load = loaders[id]
  if (!load) throw new Error(`Unknown map ${id}`)
  const map = buildFromRaw((await load()).default)
  cache.set(id, map)
  return map
}
