import { SHAPES, generateWorld } from './generate'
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
  { id: 'pangaea', name: 'Pangaea', blurb: 'One supercontinent, no escape' },
  { id: 'archipelago', name: 'Archipelago', blurb: 'Hundreds of islands' },
  { id: 'twin', name: 'Twin Continents', blurb: 'Two landmasses, one strait' },
  { id: 'ring', name: 'The Ring', blurb: 'Land around an inner sea' },
  { id: 'lakes', name: 'Lakelands', blurb: 'Endless land full of holes' },
  { id: 'fjords', name: 'Fjords', blurb: 'Coast everywhere you look' },
]

const loaders: Record<string, () => Promise<{ default: WorldRaw }>> = {
  earth: () => import('../data/worlds/earth.json'),
  europe: () => import('../data/worlds/europe.json'),
  'north-america': () => import('../data/worlds/north-america.json'),
  asia: () => import('../data/worlds/asia.json'),
}

const cache = new Map<string, World>()

export const isGenerated = (id: string) => id in SHAPES

/** `seed` only matters for generated worlds. */
export async function loadWorld(id: string, seed = 1): Promise<World> {
  if (isGenerated(id)) return generateWorld(seed, id)
  const hit = cache.get(id)
  if (hit) return hit
  const load = loaders[id]
  if (!load) throw new Error(`Unknown world ${id}`)
  const w = buildFromRaw((await load()).default)
  cache.set(id, w)
  return w
}
