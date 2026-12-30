import { ArrowLeft, Dices, Play } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { readSetup, writeSetup } from '../game/saves'
import { PixelView, type Scene } from '../render/pixelView'
import { wonList } from '../game/achievements'
import { AI } from '../sim/balance'
import { MODES, MUTATORS, PLAYER_COLORS, SCENARIOS, TRAITS, type ModeId } from '../sim/content'
import { traitOf } from '../sim/nation'
import { maxAi } from '../sim/state'
import type { Difficulty, MatchConfig } from '../sim/types'
import { MAPS, isGenerated, loadWorld } from '../world'
import type { World } from '../world/types'
import { FxText } from './Nation'

interface Settings { worldId: string; aiCount: number; difficulty: Difficulty; speed: number; seed: number; mode: ModeId; trait: string; mutators: string[]; color: string; name: string }

export const BASE_CONFIG: MatchConfig = { worldId: 'earth', seed: 1, startX: -1, startY: -1, playerName: 'You', aiCount: 120, difficulty: 'normal', speed: 1 }

const DIFFS: { id: Difficulty; blurb: string }[] = [
  { id: 'easy', blurb: 'Slow, forgiving rivals; your land is very hard to take' },
  { id: 'normal', blurb: 'A fair fight with a home advantage' },
  { id: 'hard', blurb: 'Fast, focused, bonus income' },
  { id: 'expert', blurb: 'Ruthless and hunts you down' },
]

const rand = () => Math.floor(Math.random() * 1e9)


export function Setup({ tab: first, onBack, onStart }: { tab?: 'scenarios'; onBack: () => void; onStart: (c: MatchConfig) => void }) {
  const [tab, setTab] = useState<'custom' | 'scenarios'>(first ?? 'custom')
  const saved = useMemo(() => readSetup<Settings>(), [])
  const [worldId, setWorldId] = useState(MAPS.some((m) => m.id === saved.worldId) ? saved.worldId! : 'earth')
  const [aiCount, setAi] = useState(saved.aiCount ?? 120)
  const [difficulty, setDiff] = useState<Difficulty>(saved.difficulty ?? 'normal')
  const [speed, setSpeed] = useState(saved.speed ?? 2)
  const [seed, setSeed] = useState(saved.seed ?? rand())
  const [mode, setMode] = useState<ModeId>(MODES.some((m) => m.id === saved.mode) ? saved.mode! : 'classic')
  const [trait, setTrait] = useState(saved.trait ?? '')
  const [mutators, setMut] = useState<string[]>(saved.mutators ?? [])
  const [color, setColor] = useState(saved.color ?? PLAYER_COLORS[0])
  const [name, setName] = useState(saved.name ?? '')
  const [won] = useState(wonList)
  const toggle = (id: string) => setMut((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]))
  const surprise = () => {
    const pick = <T,>(l: readonly T[]) => l[Math.floor(Math.random() * l.length)]
    setWorldId(pick(MAPS).id); setSeed(rand()); setMode(pick(MODES).id); setTrait(pick(TRAITS).id); setMut([...new Set([pick(MUTATORS).id, pick(MUTATORS).id])]); setColor(pick(PLAYER_COLORS))
  }
  const [world, setWorld] = useState<World | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<Scene | null>(null)

  useEffect(() => {
    let dead = false
    setWorld(null)
    loadWorld(worldId, seed).then((w) => {
      if (dead) return
      setWorld(w)
      setAi((a) => Math.min(a, maxAi(w)))
    })
    return () => { dead = true }
  }, [worldId, seed])

  useEffect(() => {
    if (!world || !canvas.current) return
    const s: Scene = { world, state: null, playerId: 0, selectedBuilding: -1, highlightEmpire: -1, placing: null, focus: null }
    scene.current = s
    const view = new PixelView(canvas.current, s)
    return () => view.destroy()
  }, [world])


  const go = () => {
    if (!world) return
    writeSetup({ worldId, aiCount, difficulty, speed, seed, mode, trait, mutators, color, name })
    onStart({ worldId, seed, startX: -1, startY: -1, playerName: name.trim() || 'You', aiCount, difficulty, speed, mode, trait, mutators, color })
  }
  const play = (id: string) => {
    writeSetup({ worldId, aiCount, difficulty, speed, seed, mode, trait, mutators, color, name })
    onStart({ ...BASE_CONFIG, speed, color, playerName: name.trim() || 'You', seed: rand(), ...SCENARIOS.find((x) => x.id === id)!.config, scenario: id })
  }

  return (
    <div className="flex h-full w-full flex-col bg-ink md:flex-row">
      <aside className="panel z-10 order-2 flex max-h-[55%] shrink-0 flex-col gap-5 overflow-y-auto rounded-none border-0 border-t p-5 md:order-1 md:max-h-none md:w-[390px] md:border-r md:border-t-0" style={{ touchAction: 'pan-y' }}>
        <div className="flex items-center gap-3">
          <button className="btn px-3" onClick={onBack} aria-label="Back"><ArrowLeft size={16} /></button>
          <h2 className="text-xl font-black tracking-wide">MATCH SETUP</h2>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button className="chip" data-on={tab === 'custom'} onClick={() => setTab('custom')}>CUSTOM</button>
          <button className="chip" data-on={tab === 'scenarios'} onClick={() => setTab('scenarios')}>SCENARIOS</button>
        </div>
        <Section title="Your country">
          <input type="text" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} placeholder="Country name" aria-label="Country name" className="mb-2 w-full rounded-md border border-edge bg-panel2 px-3 py-2 text-sm font-bold outline-none focus:border-gold" />
          <div className="flex flex-wrap gap-1.5">{PLAYER_COLORS.map((c) => <button key={c} aria-label={`Colour ${c}`} aria-pressed={c === color} className={`h-7 w-7 cursor-pointer rounded-md border-2 ${c === color ? 'border-gold' : 'border-transparent'}`} style={{ background: c }} onClick={() => setColor(c)} />)}</div>
        </Section>
        {tab === 'scenarios' ? (
          <div className="flex flex-col gap-2">
            {SCENARIOS.map((x) => (
              <button key={x.id} className="chip text-left normal-case" onClick={() => play(x.id)}>
                <span className="flex justify-between gap-2 tracking-normal"><span>{x.name}</span><span className={won.has(x.id) ? 'text-teal' : 'text-mute'}>{won.has(x.id) ? '✓ won' : x.config.difficulty}</span></span>
                <span className="block text-[0.68rem] font-semibold tracking-normal text-mute">{x.text}</span>
              </button>
            ))}
          </div>
        ) : <>
        <button className="btn" onClick={surprise}><Dices size={16} /> Surprise me</button>

        <Section title="World">
          <div className="grid grid-cols-2 gap-1.5">
            {MAPS.map((m) => (
              <button key={m.id} className="chip px-1 text-[0.68rem]" data-on={m.id === worldId} onClick={() => setWorldId(m.id)}>{m.name}</button>
            ))}
          </div>
          <p className="muted mt-1.5 text-[0.68rem]">{MAPS.find((m) => m.id === worldId)!.blurb}.</p>
          {isGenerated(worldId) && <button className="btn mt-2 w-full" onClick={() => setSeed(rand())}><Dices size={16} /> New world</button>}
        </Section>

        <Section title="Mode">
          <div className="grid grid-cols-2 gap-1.5">
            {MODES.map((m) => <button key={m.id} className="chip px-1 text-[0.68rem]" data-on={m.id === mode} onClick={() => setMode(m.id)}>{m.name}</button>)}
          </div>
          <p className="muted mt-1.5 text-[0.68rem]">{MODES.find((m) => m.id === mode)!.text}</p>
        </Section>

        <Section title="National trait">
          <select className="w-full rounded-md border border-edge bg-panel2 px-3 py-2 text-sm font-bold" value={trait} onChange={(e) => setTrait(e.target.value)} aria-label="National trait">
            <option value="">None</option>
            {TRAITS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {traitOf(trait) && <div className="mt-1.5"><FxText fx={traitOf(trait)!.fx} /></div>}
        </Section>

        <Section title={`AI countries · ${aiCount}`}>
          <input type="range" min={1} max={world ? maxAi(world) : 12} value={aiCount} onChange={(e) => setAi(+e.target.value)} className="w-full" />
        </Section>

        <Section title="AI difficulty">
          <div className="grid grid-cols-4 gap-2">
            {DIFFS.map((d) => <button key={d.id} className="chip px-1 text-[0.68rem]" data-on={d.id === difficulty} onClick={() => setDiff(d.id)}>{d.id.toUpperCase()}</button>)}
          </div>
          <p className="muted mt-1.5 text-[0.68rem]">You pick your starting spot on the map once the match loads.</p>
          <p className="muted mt-1.5 text-[0.68rem]">{DIFFS.find((d) => d.id === difficulty)!.blurb} · thinks every {AI[difficulty].interval}s</p>
        </Section>

        <Section title="Game speed">
          <div className="grid grid-cols-4 gap-2">
            {[1, 2, 4, 8].map((s) => <button key={s} className="chip" data-on={s === speed} onClick={() => setSpeed(s)}>{s}×</button>)}
          </div>
        </Section>

        <Section title={`Special rules · ${mutators.length}`}>
          <div className="flex flex-wrap gap-1.5">
            {MUTATORS.map((m) => <button key={m.id} className="chip px-2 py-1 text-[0.66rem] tracking-normal" data-on={mutators.includes(m.id)} aria-pressed={mutators.includes(m.id)} onClick={() => toggle(m.id)}>{m.name}</button>)}
          </div>
          {mutators.length > 0 && <ul className="mt-2 flex flex-col gap-1">{MUTATORS.filter((m) => mutators.includes(m.id)).map((m) => <li key={m.id} className="text-[0.68rem] font-bold text-mute">{m.name}{m.side === 'me' ? ' (you)' : m.side === 'them' ? ' (rivals)' : ''}: {m.text ?? <FxText fx={m.fx!} />}</li>)}</ul>}
        </Section>

        <button className="btn btn-gold sticky bottom-0 mt-auto shrink-0 py-4 text-base" disabled={!world} onClick={go}>
          <Play size={18} fill="currentColor" /> Start match
        </button>
        </>}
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
