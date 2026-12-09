import { ArrowLeft, Dices, Play, Shuffle } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { readSetup, writeSetup } from '../game/saves'
import { PixelView, type Scene } from '../render/pixelView'
import { AI } from '../sim/balance'
import { maxAi, nearestLand } from '../sim/state'
import type { Difficulty, MatchConfig } from '../sim/types'
import { MAPS, loadWorld } from '../world'
import type { World } from '../world/types'

interface Settings { worldId: string; aiCount: number; difficulty: Difficulty; speed: number; seed: number; playerName: string }

const DIFFS: { id: Difficulty; blurb: string }[] = [
  { id: 'easy', blurb: 'Slow, forgiving rivals' },
  { id: 'normal', blurb: 'A fair fight' },
  { id: 'hard', blurb: 'Fast, focused, bonus income' },
  { id: 'expert', blurb: 'Ruthless and hunts you down' },
]

const rand = () => Math.floor(Math.random() * 1e9)

function randomLand(w: World): { x: number; y: number } {
  const m = w.masses.filter((o) => o.size >= 3000)
  const mass = m[Math.floor(Math.random() * m.length)] ?? w.masses[0]
  const p = mass.samples[Math.floor(Math.random() * mass.samples.length)]
  return { x: p % w.w, y: (p / w.w) | 0 }
}

export function Setup({ onBack, onStart }: { onBack: () => void; onStart: (c: MatchConfig) => void }) {
  const saved = useMemo(() => readSetup<Settings>(), [])
  const [worldId, setWorldId] = useState(MAPS.some((m) => m.id === saved.worldId) ? saved.worldId! : 'earth')
  const [aiCount, setAi] = useState(saved.aiCount ?? 12)
  const [difficulty, setDiff] = useState<Difficulty>(saved.difficulty ?? 'normal')
  const [speed, setSpeed] = useState(saved.speed ?? 2)
  const [seed, setSeed] = useState(saved.seed ?? rand())
  const [name, setName] = useState(saved.playerName ?? '')
  const [world, setWorld] = useState<World | null>(null)
  const [start, setStart] = useState<{ x: number; y: number } | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<Scene | null>(null)

  useEffect(() => {
    let dead = false
    setWorld(null)
    loadWorld(worldId, seed).then((w) => {
      if (dead) return
      setWorld(w)
      setStart(randomLand(w))
      setAi((a) => Math.min(a, maxAi(w)))
    })
    return () => { dead = true }
  }, [worldId, seed])

  useEffect(() => {
    if (!world || !canvas.current) return
    const s: Scene = { world, state: null, playerId: 0, selectedBuilding: -1, highlightEmpire: -1, placing: null, focus: null }
    scene.current = s
    const view = new PixelView(canvas.current, s)
    view.handlers = {
      onClick: (x, y) => {
        if (x < 0) return
        const p = nearestLand(world, x, y)
        if (p >= 0) setStart({ x: p % world.w, y: (p / world.w) | 0 })
      },
    }
    return () => view.destroy()
  }, [world])

  useEffect(() => { if (scene.current) scene.current.focus = start }, [start, world])

  const go = () => {
    if (!world || !start) return
    writeSetup({ worldId, aiCount, difficulty, speed, seed, playerName: name })
    onStart({ worldId, seed, startX: start.x, startY: start.y, playerName: name.trim(), aiCount, difficulty, speed })
  }

  return (
    <div className="flex h-full w-full flex-col bg-ink md:flex-row">
      <aside className="panel z-10 order-2 flex max-h-[55%] shrink-0 flex-col gap-5 overflow-y-auto rounded-none border-0 border-t p-5 md:order-1 md:max-h-none md:w-[390px] md:border-r md:border-t-0" style={{ touchAction: 'pan-y' }}>
        <div className="flex items-center gap-3">
          <button className="btn px-3" onClick={onBack} aria-label="Back"><ArrowLeft size={16} /></button>
          <h2 className="text-xl font-black tracking-wide">MATCH SETUP</h2>
        </div>

        <Section title="Your country">
          <input className="w-full rounded-md border border-edge bg-panel2 px-3 py-2 text-sm font-bold outline-none focus:border-gold" maxLength={20} placeholder="Random name" value={name} onChange={(e) => setName(e.target.value)} style={{ userSelect: 'text' }} />
        </Section>

        <Section title="World">
          <div className="grid grid-cols-1 gap-2">
            {MAPS.map((m) => (
              <button key={m.id} className="chip flex items-center justify-between text-left" data-on={m.id === worldId} onClick={() => setWorldId(m.id)}>
                <span>{m.name.toUpperCase()}</span>
                <span className="muted text-[0.62rem] font-semibold normal-case tracking-normal">{m.blurb}</span>
              </button>
            ))}
          </div>
          {worldId === 'random' && <button className="btn mt-2 w-full" onClick={() => setSeed(rand())}><Dices size={16} /> New world</button>}
        </Section>

        <Section title="Starting position">
          <div className="flex items-center gap-2">
            <p className="muted flex-1 text-[0.7rem]">Click anywhere on land to place your capital. Everyone starts small; most land is unclaimed.</p>
            <button className="btn px-3" title="Random spot" onClick={() => world && setStart(randomLand(world))}><Shuffle size={16} /></button>
          </div>
        </Section>

        <Section title={`AI countries · ${aiCount}`}>
          <input type="range" min={1} max={world ? maxAi(world) : 12} value={aiCount} onChange={(e) => setAi(+e.target.value)} className="w-full" />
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

        <button className="btn btn-gold mt-auto py-4 text-base" disabled={!world || !start} onClick={go}>
          <Play size={18} fill="currentColor" /> Start match
        </button>
      </aside>

      <main className="relative order-1 min-h-0 flex-1 md:order-2">
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
        {!world && <div className="absolute inset-0 grid place-items-center"><span className="label animate-pulse">Loading world…</span></div>}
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
