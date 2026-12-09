import { useEffect, useRef } from 'react'
import { PixelView } from '../render/pixelView'
import { loadWorld } from '../world'

/** Slowly drifting Earth for the menu background. */
export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let view: PixelView | null = null
    let dead = false
    loadWorld('earth').then((world) => {
      if (dead || !ref.current) return
      view = new PixelView(ref.current, { world, state: null, playerId: 0, selectedBuilding: -1, highlightEmpire: -1, placing: null, focus: null })
      view.drift = true
    })
    return () => { dead = true; view?.destroy() }
  }, [])
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />
}
