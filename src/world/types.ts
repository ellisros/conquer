/** On-disk world: alternating run lengths (water first) of a land mask, row-major. */
export interface WorldRaw {
  id: string
  name: string
  w: number
  h: number
  /** Miller-projection y of the top row and per-pixel step, for latitude lookups */
  rawTop: number
  rawPerPx: number
  rle: number[]
}

export interface Landmass {
  id: number
  size: number
  /** every 16th pixel: cheap uniform samples for placing things */
  samples: Int32Array
}

export const NAV_CELL = 6

export interface World {
  id: string
  name: string
  w: number
  h: number
  /** 1 = land */
  land: Uint8Array
  landCount: number
  latOf(y: number): number
  /** coarse ocean grid used by ships: 0 = not sailable, otherwise which connected sea the cell is in */
  nav: Uint8Array
  navW: number
  navH: number
  /** landmass label per pixel (0 = water or tiny speck) */
  mass: Uint16Array
  masses: Landmass[]
}
