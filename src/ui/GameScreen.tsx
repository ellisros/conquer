import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Game } from '../game/game'
import { MapView } from '../render/mapView'
import { computeStats } from '../sim/stats'
import { PLAYER_ID } from '../sim/state'
import { Attacks, Controls, Leaderboard, ResourceBar, TerritoryPanel, ToastView, Tooltip, TopBar } from './Hud'
import { EndModal, PauseMenu, StatsModal } from './Modals'

export function GameScreen({ game, onQuit, onRematch }: { game: Game; onQuit: () => void; onRematch: () => void }) {
  const version = useSyncExternalStore(game.subscribe, game.getVersion)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [tip, setTip] = useState<{ tid: number; x: number; y: number } | null>(null)
  const [menu, setMenu] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const [watching, setWatching] = useState(false)
  const wasPaused = useRef(false)
  const menuOpen = useRef(false)
  const stats = useMemo(() => computeStats(game.state, game.map), [game, version]) // eslint-disable-line react-hooks/exhaustive-deps

  const openMenu = (open: boolean) => {
    if (open) { wasPaused.current = game.paused; game.setPaused(true) } else game.setPaused(wasPaused.current)
    menuOpen.current = open
    setMenu(open)
  }

  useEffect(() => {
    const view = new MapView(canvas.current!, game)
    view.handlers = {
      onHover: (tid, x, y) => { game.hover = tid; setTip(tid >= 0 ? { tid, x, y } : null) },
      onClick: (tid, _x, _y, button) => {
        if (button !== 0 || game.paused) return
        if (tid < 0) { game.selected = -1; game.notify(); return }
        if (game.state.territories[tid].owner === PLAYER_ID) game.selected = game.selected === tid ? -1 : tid
        else if (game.player.alive) game.invade(tid)
        game.notify()
      },
    }
    view.focus(game.state.config.startTerritory)
    if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game

    let last = performance.now()
    let raf = requestAnimationFrame(function loop(now) {
      game.update(Math.min(1, (now - last) / 1000), now)
      last = now
      raf = requestAnimationFrame(loop)
    })

    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement) return
      if (e.code === 'Space') { e.preventDefault(); game.setPaused(!game.paused) }
      else if (e.key >= '1' && e.key <= '4') game.setSpeed([1, 2, 4, 8][+e.key - 1])
      else if (e.key === 'Tab') { e.preventDefault(); setStatsOpen((s) => !s) }
      else if (e.key === 'Escape') {
        if (game.selected >= 0) { game.selected = -1; game.notify() } else openMenu(!menuOpen.current)
      } else if (e.key === '+' || e.key === '=') view.zoomBy(1.3)
      else if (e.key === '-') view.zoomBy(1 / 1.3)
    }
    window.addEventListener('keydown', key)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', key)
      view.destroy()
      game.save()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game])

  const eliminated = !game.player.alive && !game.state.over && !watching
  return (
    <div className="relative h-full w-full">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      <div className="pointer-events-none absolute inset-0 flex flex-col gap-3 p-3">
        <div className="relative flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 max-w-full lg:absolute lg:left-1/2 lg:-translate-x-1/2"><TopBar game={game} stats={stats} /></div>
          <div className="ml-auto lg:ml-0 lg:absolute lg:right-0"><Controls game={game} onStats={() => setStatsOpen(true)} onMenu={() => openMenu(true)} /></div>
        </div>
        <div className="flex min-h-0 flex-1 items-start justify-between gap-3 lg:pt-16">
          <div className="pt-0 lg:pt-0"><Attacks game={game} /></div>
          <div className="flex flex-col items-end gap-3 lg:pt-0">
            <Leaderboard game={game} stats={stats} />
            <TerritoryPanel game={game} onClose={() => { game.selected = -1; game.notify() }} />
          </div>
        </div>
        <div className="flex flex-col items-center gap-2">
          <ToastView game={game} />
          <ResourceBar game={game} stats={stats} />
        </div>
      </div>
      <Tooltip game={game} tip={game.paused ? null : tip} />
      {menu && <PauseMenu game={game} onResume={() => openMenu(false)} onQuit={onQuit} />}
      {statsOpen && !menu && <StatsModal game={game} stats={stats} onClose={() => setStatsOpen(false)} />}
      {(game.state.over || eliminated) && !menu && (
        <EndModal game={game} stats={stats} onMenu={onQuit} onRematch={onRematch} onWatch={eliminated ? () => setWatching(true) : undefined} />
      )}
    </div>
  )
}
