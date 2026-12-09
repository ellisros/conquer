import { useEffect, useRef } from 'react'
import { MapView, type Scene } from '../render/mapView'
import { loadMap } from '../maps'

/** Slowly drifting Earth for the menu background. */
export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let view: MapView | null = null
    let dead = false
    loadMap('earth').then((map) => {
      if (dead || !ref.current) return
      const scene: Scene = { map, state: null, ownerColor: () => null, selected: -1, hover: -1 }
      view = new MapView(ref.current, scene)
      view.drift = true
    })
    return () => { dead = true; view?.destroy() }
  }, [])
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />
}
