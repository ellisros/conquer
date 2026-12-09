import { ArrowLeft, Dices, Play, Shuffle } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { readSetup, writeSetup } from '../game/saves'
import { MAPS, loadMap } from '../maps'
import type { MapData } from '../maps/types'
import { MapView, type Scene } from '../render/mapView'
import { AI } from '../sim/balance'
import { PLAYER_COLOR, maxAi } from '../sim/state'
import type { Difficulty, MatchConfig } from '../sim/types'

interface Settings { mapId: string; aiCount: number; difficulty: Difficulty; speed: number; seed: number }

const DIFFS: { id: Difficulty; blurb: string }[] = [
  { id: 'easy', blurb: 'Slow, forgiving rivals' },
  { id: 'normal', blurb: 'A fair fight' },
  { id: 'hard', blurb: 'Fast, focused, bonus income' },
  { id: 'expert', blurb: 'Ruthless and hunts you down' },
]

const rand = () => Math.floor(Math.random() * 1e9)

export function Setup({ onBack, onStart }: { onBack: () => void; onStart: (c: MatchConfig) => void }) {
  const saved = useMemo(() => readSetup<Settings>(), [])
  const [mapId, setMapId] = useState(MAPS.some((m) => m.id === saved.mapId) ? saved.mapId! : 'earth')
  const [aiCount, setAi] = useState(saved.aiCount ?? 12)
  const [difficulty, setDiff] = useState<Difficulty>(saved.difficulty ?? 'normal')
  const [speed, setSpeed] = useState(saved.speed ?? 2)
  const [seed, setSeed] = useState(saved.seed ?? rand())
  const [map, setMap] = useState<MapData | null>(null)
  const [start, setStart] = useState(-1)
  const [tip, setTip] = useState<{ tid: number; x: number; y: number } | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<Scene | null>(null)

  useEffect(() => {
    let dead = false
    setMap(null)
    loadMap(mapId, seed).then((m) => {
      if (dead) return
      setMap(m)
      setStart(Math.floor(Math.random() * m.territories.length))
      setAi((a) => Math.min(a, maxAi(m)))
    })
    return () => { dead = true }
  }, [mapId, seed])

  // The map view lives as long as the loaded map.
  useEffect(() => {
    if (!map || !canvas.current) return
    const s: Scene = { map, state: null, ownerColor: (t) => (t === s.selected ? PLAYER_COLOR : null), selected: -1, hover: -1 }
    scene.current = s
    const view = new MapView(canvas.current, s)
    view.handlers = {
      onHover: (tid, x, y) => { s.hover = tid; setTip(tid >= 0 ? { tid, x, y } : null) },
      onClick: (tid) => { if (tid >= 0) setStart(tid) },
    }
    return () => view.destroy()
  }, [map])

  useEffect(() => {
    if (scene.current) scene.current.selected = start
  }, [start, map])

  const go = () => {
    if (!map || start < 0) return
    writeSetup({ mapId, aiCount, difficulty, speed, seed })
    onStart({ mapId, seed, startTerritory: start, aiCount, difficulty, speed })
  }

  const sorted = useMemo(() => (map ? [...map.territories].sort((a, b) => a.name.localeCompare(b.name)) : []), [map])
  const hovered = tip && map ? map.territories[tip.tid] : null
  const crowd = hovered ? hovered.neighbours.length : 0
  const cur = map && start >= 0 ? map.territories[start] : null

  return (
    <div className="flex h-full w-full flex-col bg-ink md:flex-row">
      <aside className="panel z-10 order-2 flex max-h-[55%] shrink-0 flex-col gap-5 overflow-y-auto rounded-none border-0 border-t p-5 md:order-1 md:max-h-none md:w-[390px] md:border-r md:border-t-0" style={{ touchAction: 'pan-y' }}>
        <div className="flex items-center gap-3">
          <button className="btn px-3" onClick={onBack} aria-label="Back"><ArrowLeft size={16} /></button>
          <h2 className="text-xl font-black tracking-wide">MATCH SETUP</h2>
        </div>

        <Section title="Map">
          <div className="grid grid-cols-1 gap-2">
            {MAPS.map((m) => (
              <button key={m.id} className="chip flex items-center justify-between text-left" data-on={m.id === mapId} onClick={() => setMapId(m.id)}>
                <span>{m.name.toUpperCase()}</span>
                <span className="muted text-[0.62rem] font-semibold normal-case tracking-normal">{m.blurb}</span>
              </button>
            ))}
          </div>
          {mapId === 'random' && (
            <button className="btn mt-2 w-full" onClick={() => setSeed(rand())}><Dices size={16} /> New world</button>
          )}
        </Section>

        <Section title={`Starting country${cur ? ` · ${cur.name}` : ''}`}>
          <div className="flex gap-2">
            <select className="min-w-0 flex-1 rounded-md border border-edge bg-panel2 px-2 py-2 text-sm font-bold" value={start} onChange={(e) => setStart(+e.target.value)}>
              {sorted.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button className="btn px-3" title="Random country" onClick={() => map && setStart(Math.floor(Math.random() * map.territories.length))}><Shuffle size={16} /></button>
          </div>
          <p className="muted mt-1.5 text-[0.68rem]">…or click any country on the map.</p>
        </Section>

        <Section title={`AI opponents · ${aiCount}`}>
          <input type="range" min={1} max={map ? maxAi(map) : 12} value={aiCount} onChange={(e) => setAi(+e.target.value)} className="w-full" />
          <p className="muted text-[0.68rem]">The rest of the map starts unclaimed.</p>
        </Section>

        <Section title="AI difficulty">
          <div className="grid grid-cols-4 gap-2">
            {DIFFS.map((d) => <button key={d.id} className="chip px-1 text-[0.68rem]" data-on={d.id === difficulty} onClick={() => setDiff(d.id)}>{d.id.toUpperCase()}</button>)}
          </div>
          <p className="muted mt-1.5 text-[0.68rem]">{DIFFS.find((d) => d.id === difficulty)!.blurb} · thinks every {AI[difficulty].interval}s</p>
        </Section>

        <Section title="Game speed">
          <div className="grid grid-cols-4 gap-2">
            {[1, 2, 4, 8].map((s) => <button key={s} className="chip" data-on={s === speed} onClick={() => setSpeed(s)}>{s}×</button>)}
          </div>
        </Section>

        <button className="btn btn-gold mt-auto py-4 text-base" disabled={!map || start < 0} onClick={go}>
          <Play size={18} fill="currentColor" /> Start match
        </button>
      </aside>

      <main className="relative order-1 min-h-0 flex-1 md:order-2">
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
        {!map && <div className="absolute inset-0 grid place-items-center"><span className="label animate-pulse">Loading map…</span></div>}
        {hovered && tip && (
          <div className="pointer-events-none fixed z-20 rounded-md border border-edge bg-[#201f23] px-4 py-3 shadow-xl" style={{ left: Math.min(tip.x + 16, window.innerWidth - 280), top: tip.y + 16 }}>
            <div className="text-sm font-black">{hovered.name} <span className="text-mute">•</span> Unclaimed</div>
            <div className="mt-1 text-xs font-bold text-orange-300">Neighbours {crowd} nearby {crowd >= 6 ? '• crowded start' : crowd <= 2 ? '• quiet start' : '• balanced start'}</div>
            <div className="mt-1 text-xs font-bold text-gold">Click to place your capital here</div>
          </div>
        )}
      </main>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="label mb-2">{title}</h3>
      {children}
    </section>
  )
}
