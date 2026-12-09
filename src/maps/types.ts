/** Compact on-disk map: run-length encoded grid, value = territory id + 1, 0 = water. */
export interface MapRaw {
  id: string
  name: string
  w: number
  h: number
  names: string[]
  rle: number[]
}

export interface Link {
  id: number
  /** true when the only connection is across water */
  sea: boolean
}

export interface MapTerritory {
  id: number
  name: string
  cells: number
  /** share of world control: grows slower than area so giants do not decide matches alone */
  weight: number
  /** label anchor (grid coordinates) inside the largest landmass */
  cx: number
  cy: number
  /** width of the largest landmass, for label sizing */
  labelW: number
  neighbours: Link[]
}

export interface MapData {
  id: string
  name: string
  w: number
  h: number
  /** territory id + 1 per cell, 0 = water */
  grid: Uint16Array
  territories: MapTerritory[]
  cellsOf: Int32Array[]
  landCells: number
  totalWeight: number
}
