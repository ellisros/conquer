import { useEffect, useRef } from 'react'
import type { PixelView } from '../render/pixelView'
import type { World } from '../world/types'

/** World overview: redrawn a few times a second; click or drag to move the camera. */
export function Minimap({ world, view }: { world: World; view: () => PixelView | null }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const W = 208, H = Math.round((W * world.h) / world.w)

  useEffect(() => {
    const c = ref.current!
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    c.width = W * dpr; c.height = H * dpr
    const ctx = c.getContext('2d')!
    ctx.scale(dpr, dpr)
    const id = window.setInterval(() => view()?.paintMinimap(ctx, W, H), 250)
    return () => clearInterval(id)
  }, [W, H, view])

  const go = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    view()?.centerOn(((e.clientX - r.left) / r.width) * world.w, ((e.clientY - r.top) / r.height) * world.h)
  }

  return (
    <canvas
      ref={ref}
      className="panel pointer-events-auto block cursor-crosshair p-0"
      style={{ width: W, height: H, touchAction: 'none' }}
      aria-label="World minimap: click to move the camera"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); go(e) }}
      onPointerMove={(e) => { if (e.buttons) go(e) }}
    />
  )
}
