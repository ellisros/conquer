import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Game } from '../game/game'
import { sound } from '../audio/sound'
import { MAP_LEGEND, PixelView } from '../render/pixelView'
import { BUILDINGS, WEAPON_INFO } from '../sim/balance'
import { BUILDING_TYPES, WEAPONS } from '../sim/types'
import { BannerView, OfferCard, Controls, Dock, Feed, Fronts, InfoPanel, Leaderboard, Objectives, SpawnPanel, ToastView, Tooltip, TopBar, type Tip } from './Hud'
import { display } from '../game/display'
import { Minimap } from './Minimap'
import { NATION_TABS, NationBar, NationPanel, type NationTab } from './Nation'
import { EndModal, PauseMenu, SettingsModal, StatsModal } from './Modals'

export function GameScreen({ game, onQuit, onRematch, onAgain }: { game: Game; onQuit: () => void; onRematch: () => void; onAgain: () => void }) {
  useSyncExternalStore(game.subscribe, game.getVersion)
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef<PixelView | null>(null)
  const setTip = useRef<(t: Tip | null) => void>(() => {})
  const bindTip = useCallback((set: (t: Tip | null) => void) => { setTip.current = set }, [])
  const [menu, setMenu] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const [settings, setSettings] = useState(false)
  const [tab, setTab] = useState<NationTab | null>(null)
  const panelOpen = useRef(false)
  panelOpen.current = tab !== null
  const [mini, setMini] = useState(() => localStorage.getItem('conquer.minimap') !== '0')
  const toggleMini = () => setMini((m) => { localStorage.setItem('conquer.minimap', m ? '0' : '1'); return !m })
  const getView = useCallback(() => viewRef.current, [])
  const [watching, setWatching] = useState(false)
  const wasPaused = useRef(false)
  const menuOpen = useRef(false)

  const openMenu = (open: boolean) => {
    if (open) { wasPaused.current = game.paused; game.setPaused(true) } else game.setPaused(wasPaused.current)
    menuOpen.current = open
    setMenu(open)
  }

  const find = () => {
    const p = game.player
    const c = game.state.buildings.find((b) => b.owner === 0 && b.type === 'city')
    const x = c ? c.x : p.pixels ? p.sx / p.pixels : game.state.config.startX
    const y = c ? c.y : p.pixels ? p.sy / p.pixels : game.state.config.startY
    viewRef.current?.flyTo(x, y)
  }
  const fly = (x: number, y: number) => viewRef.current?.flyTo(x, y)

  useEffect(() => {
    const view = new PixelView(canvas.current!, game)
    viewRef.current = view
    game.onPanel = setTab
    let shift = false // held: keep placing or firing
    view.handlers = {
      onHover: (x, y, cx, cy) => {
        game.hover = x >= 0 ? { x, y } : null
        if (game.placing) game.aim(x, y)
        if (game.aiming) { game.aiming.x = x; game.aiming.y = y }
        setTip.current(x >= 0 && !game.placing && !game.aiming ? { x, y, cx, cy } : null)
      },
      onClick: (x, y, _cx, _cy, button) => {
        if (game.spawning) { if (button === 0 && x >= 0) game.spawnAt(x, y); return }
        if (game.paused) return
        if (game.placing) {
          if (button !== 0 && x < 0) return
          if (x >= 0) game.tryPlace(x, y, shift)
          return
        }
        if (game.aiming) {
          if (button !== 0) game.cancelAiming()
          else if (x >= 0) game.fire(x, y, shift)
          return
        }
        // Left-click on someone else's land attacks it (repeat clicks reinforce); anything else, or
        // right-click / long-press, inspects.
        const slack = Math.max(2, 9 / view.view.k)
        if (!display.quickAttack || button !== 0 || x < 0 || !game.player.alive || !game.isLand(x, y) || game.ownerAt(x, y) === game.playerId) { game.select(x, y, slack); return }
        const owner = game.ownerAt(x, y)
        if (owner >= 0 && game.atPeace(owner)) { game.select(x, y, slack); game.say(`Peace treaty with ${game.state.empires[owner].name}: break it from the panel to attack`, 'info'); return }
        game.attackAt(x, y)
      },
    }
    if (game.spawning) view.resetView(); else { const p = game.player; view.focus(p.sx / Math.max(1, p.pixels), p.sy / Math.max(1, p.pixels)); sound.startMusic() }
    if (import.meta.env.DEV) Object.assign(window, { __game: game, __view: view })

    let last = performance.now()
    let raf = requestAnimationFrame(function loop(now) {
      game.update(Math.min(1, (now - last) / 1000), now)
      last = now
      raf = requestAnimationFrame(loop)
    })

    const key = (e: KeyboardEvent) => {
      shift = e.shiftKey
      if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement && e.target.type === 'text') return
      if (e.target instanceof HTMLButtonElement && (e.key === 'Enter' || e.code === 'Space')) return // the button handles it
      const k = e.key.toLowerCase()
      const bt = BUILDING_TYPES.find((t) => BUILDINGS[t].key.toLowerCase() === k)
      const wp = WEAPONS.find((t) => WEAPON_INFO[t].key.toLowerCase() === k)
      if (game.spawning) { if (e.key === 'Enter') game.begin(); return }
      const nt = NATION_TABS.find((t) => t.key.toLowerCase() === k)
      if (nt && !e.ctrlKey && !e.metaKey) { setTab((t) => (t === nt.id ? null : nt.id)); return }
      if (bt && !e.ctrlKey && !e.metaKey) { game.startPlacing(bt); return }
      if (wp && !e.ctrlKey && !e.metaKey) { game.startAiming(wp); return }
      if (e.code === 'Space') { e.preventDefault(); game.setPaused(!game.paused) }
      else if (e.key >= '1' && e.key <= '4') game.setSpeed([1, 2, 4, 8][+e.key - 1])
      else if (e.key === 'Tab') { e.preventDefault(); setStatsOpen((s) => !s) }
      else if (e.key === 'Escape') {
        if (game.placing) game.cancelPlacing()
        else if (game.aiming) game.cancelAiming()
        else if (panelOpen.current) setTab(null)
        else if (game.selPixel) game.clearSelection()
        else openMenu(!menuOpen.current)
      } else if (e.key === 'Delete' && game.selectedBuilding >= 0) game.demolish(game.selectedBuilding)
      else if (e.key === '+' || e.key === '=') view.zoomBy(1.4)
      else if (e.key === '-') view.zoomBy(1 / 1.4)
      else if (k === 'h') find()
      else if (k === 'm') toggleMini()
      else if (k === 'v') game.cycleMapMode()
      else if (k === '[' || k === ']') game.setTroopPct(Math.max(5, Math.min(100, game.troopPct + (k === ']' ? 5 : -5))))
      else if (k === '.' && game.selectedBuilding >= 0) game.upgrade(game.selectedBuilding)
      else if (e.key === 'Enter' && game.player.alive) game.expand()
      else if (e.key === 'Backspace') game.retreatAll()
    }
    const up = (e: KeyboardEvent) => { shift = e.shiftKey }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', up)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', up)
      game.onPanel = null
      view.destroy()
      game.dispose()
      game.save()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game])

  const eliminated = !game.player.alive && !game.state.over && !watching
  return (
    <div className="relative h-full w-full" style={{ cursor: game.placing || game.aiming ? 'crosshair' : undefined }}>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      <div className="pointer-events-none absolute inset-0 flex flex-col gap-2 p-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <TopBar game={game} />
          <Controls game={game} onStats={() => setStatsOpen(true)} onMenu={() => openMenu(true)} onFind={find} onZoom={(f) => viewRef.current?.zoomBy(f)} onSettings={() => setSettings(true)} onMinimap={toggleMini} minimap={mini} />
        </div>
        {!game.spawning && game.player.alive && <NationBar game={game} tab={tab} open={setTab} />}
        <div className="pointer-events-none absolute inset-x-0 top-44 flex justify-center xl:top-24">
          <BannerView game={game} onFly={fly} />
        </div>
        {game.spawning && <SpawnPanel game={game} onRandom={() => {
          const w = game.world
          for (let i = 0; i < 400; i++) {
            const m = w.masses[Math.floor(Math.random() * Math.min(6, w.masses.length))]
            const p = m.samples[Math.floor(Math.random() * m.samples.length)]
            if (!game.state.owner[p] && game.spawnAt(p % w.w, (p / w.w) | 0)) { viewRef.current?.flyTo(p % w.w, (p / w.w) | 0); break }
          }
        }} />}
        <div className="flex min-h-0 flex-1 items-start justify-between gap-2">
          {!game.spawning && (tab && game.player.alive ? <NationPanel game={game} tab={tab} setTab={setTab} /> : <div className="flex flex-col gap-2"><Objectives game={game} />{display.feed && <Feed game={game} onFly={fly} />}</div>)}
          <div className={`ml-auto max-h-full min-h-0 flex-col items-end gap-2 ${tab ? 'hidden md:flex' : 'flex'}`}>
            <Leaderboard game={game} onFly={fly} />
            <InfoPanel game={game} />
          </div>
        </div>
        <div className="flex flex-col items-center gap-1.5">
          <ToastView game={game} />
          {MAP_LEGEND[game.mapMode] && !game.spawning && <div className="pill text-center">{MAP_LEGEND[game.mapMode]}</div>}
          {game.placing && <div className="panel px-3 py-1 text-xs font-bold text-gold">Click your land to place a {BUILDINGS[game.placing.type].name} · hold Shift to place several · Esc to cancel</div>}
          {game.aiming && <div className="panel px-3 py-1 text-xs font-bold text-[#ff8a6a]">Click a target for your {WEAPON_INFO[game.aiming.weapon].name} · blue rings are enemy air defence · Esc to cancel</div>}
          {!game.spawning && <OfferCard game={game} />}
          {!game.spawning && <Fronts game={game} onFly={fly} />}
          {!game.spawning && game.player.alive && <Dock game={game} />}
        </div>
      </div>
      {mini && <div className="pointer-events-none absolute bottom-2.5 left-2.5 hidden min-[1560px]:block"><Minimap world={game.world} view={getView} /></div>}
      <Tooltip game={game} bind={bindTip} />
      {menu && <PauseMenu game={game} onResume={() => openMenu(false)} onQuit={onQuit} />}
      {statsOpen && !menu && !game.state.over && !eliminated && <StatsModal game={game} onClose={() => setStatsOpen(false)} />}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
      {(game.state.over || eliminated) && !menu && (
        <EndModal game={game} onAgain={onAgain} onMenu={onQuit} onRematch={onRematch} onWatch={eliminated ? () => setWatching(true) : undefined} />
      )}
    </div>
  )
}
