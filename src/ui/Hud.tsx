import { Shuffle, Anchor, Building2, Coins, Crosshair, Factory, Locate, Menu, Pause, Play, Plus, Minus, Shield, Swords, Timer, Trash2, Undo2, Users, BarChart3, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { SPEEDS, type Game } from '../game/game'
import { B, BUILDINGS } from '../sim/balance'
import { costFor } from '../sim/buildings'
import { PLAYER_ID } from '../sim/state'
import { BUILDING_TYPES, type BuildingType, type Empire } from '../sim/types'
import { clock, fmt } from './format'

const pct = (n: number) => (n * 100).toFixed(n < 0.1 ? 2 : 1) + '%'
const ICON: Record<BuildingType, typeof Building2> = { city: Building2, factory: Factory, port: Anchor, post: Shield }
const Dot = ({ c }: { c: string }) => <span className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: c }} />

function Stat({ icon, label, value, sub, tone }: { icon: ReactNode; label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="flex items-center gap-2" title={label}>
      <span className="text-mute">{icon}</span>
      <div>
        <div className="label muted leading-none">{label}</div>
        <div className={`text-lg font-black leading-tight tabular-nums ${tone ?? ''}`}>{value}{sub && <span className="ml-1 text-[0.68rem] font-bold text-mute">{sub}</span>}</div>
      </div>
    </div>
  )
}

export function TopBar({ game }: { game: Game }) {
  const p = game.player
  const share = p.pixels / game.world.landCount
  return (
    <div className="panel pointer-events-auto flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5">
      <div className="flex items-center gap-2 border-r border-white/10 pr-5" title="Your country">
        <span className="h-8 w-2 rounded-sm" style={{ background: p.color }} />
        <div>
          <div className="label leading-none text-gold">You</div>
          <div className="max-w-[9rem] truncate text-lg font-black leading-tight">{p.name}</div>
        </div>
      </div>
      <Stat icon={<Coins size={18} />} label="Gold" value={fmt(p.gold)} sub={`${p.income >= 0 ? '+' : ''}${p.income.toFixed(1)}/s`} tone="text-gold" />
      <Stat icon={<Users size={18} />} label="Population" value={fmt(p.pop)} sub={`/ ${fmt(p.maxPop)}`} />
      <Stat icon={<Swords size={18} />} label="Troops" value={fmt(p.troops)} sub={`/ ${fmt(p.troopCap)}`} tone="text-teal" />
      <Stat icon={<Crosshair size={18} />} label="Land" value={pct(share)} sub={`win ${B.WIN_SHARE * 100}%`} />
      <Stat icon={<Timer size={18} />} label="Time" value={clock(game.state.time)} />
    </div>
  )
}

export function Controls({ game, onStats, onMenu, onFind, onZoom }: { game: Game; onStats: () => void; onMenu: () => void; onFind: () => void; onZoom: (f: number) => void }) {
  return (
    <div className="panel pointer-events-auto flex items-center gap-1.5 p-1.5">
      <button className="btn px-2.5" title="Zoom out (-)" onClick={() => onZoom(1 / 1.5)}><Minus size={16} /></button>
      <button className="btn px-2.5" title="Zoom in (+)" onClick={() => onZoom(1.5)}><Plus size={16} /></button>
      <button className="btn px-2.5" title="Find my country" onClick={onFind}><Locate size={16} /></button>
      <div className="mx-1 h-6 w-px bg-white/10" />
      <button className="btn px-2.5" title="Pause (Space)" onClick={() => game.setPaused(!game.paused)}>{game.paused ? <Play size={16} /> : <Pause size={16} />}</button>
      {SPEEDS.map((s, i) => <button key={s} className="chip px-2" title={`Speed (${i + 1})`} data-on={!game.paused && game.speed === s} onClick={() => game.setSpeed(s)}>{s}×</button>)}
      <div className="mx-1 h-6 w-px bg-white/10" />
      <button className="btn px-2.5" title="Stats (Tab)" onClick={onStats}><BarChart3 size={16} /></button>
      <button className="btn px-2.5" title="Menu (Esc)" onClick={onMenu}><Menu size={16} /></button>
    </div>
  )
}

export function Leaderboard({ game }: { game: Game }) {
  const { state, world } = game
  const ranked = [...state.empires].filter((e) => e.alive).sort((a, b) => b.pixels - a.pixels)
  const top = ranked.slice(0, 6)
  if (!top.some((e) => e.id === PLAYER_ID) && game.player.alive) top.push(game.player)
  return (
    <div className="panel pointer-events-auto w-60 p-3">
      <div className="label muted mb-1.5">World control · {ranked.length} left</div>
      <div className="relative mb-2.5 h-3 overflow-hidden rounded-sm bg-black/60">
        <div className="absolute inset-y-0 left-0 flex">
          {ranked.slice(0, 10).map((e) => <div key={e.id} style={{ width: `${(e.pixels / world.landCount) * 100}%`, background: e.color }} />)}
        </div>
        <div className="absolute inset-y-0 w-0.5 bg-gold" style={{ left: `${B.WIN_SHARE * 100}%` }} title="Victory line" />
      </div>
      <ul className="flex flex-col gap-0.5">
        {top.map((e) => (
          <li key={e.id}>
            <button className={`flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs font-bold hover:bg-white/5 ${e.id === PLAYER_ID ? 'bg-white/5 text-gold' : ''}`}
              onClick={() => { const a = e.edge[0]; if (a !== undefined) game.select(a % world.w, (a / world.w) | 0) }}>
              <Dot c={e.color} /><span className="min-w-0 flex-1 truncate">{e === ranked[0] ? '👑 ' : ''}{e.name}</span><span className="tabular-nums text-mute">{pct(e.pixels / world.landCount)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Attacks({ game }: { game: Game }) {
  const list = game.state.attacks.filter((a) => a.attacker === PLAYER_ID || a.target === PLAYER_ID)
  if (!list.length) return null
  const nm = (id: number) => (id < 0 ? 'Unclaimed land' : game.state.empires[id].name)
  return (
    <div className="panel pointer-events-auto w-60 p-3">
      <div className="label muted mb-1.5 flex items-center gap-1.5"><Swords size={12} /> Fronts</div>
      <ul className="flex flex-col gap-1.5">
        {list.map((a) => {
          const out = a.attacker === PLAYER_ID
          return (
            <li key={a.id} className={`rounded border px-2 py-1.5 text-xs font-bold ${out ? 'border-white/10' : 'border-blood/60 bg-blood/10'}`}>
              <div className="flex items-center gap-1.5">
                {out ? <span className="text-teal">→</span> : <span className="text-blood">←</span>}
                <span className="min-w-0 flex-1 truncate">{out ? nm(a.target) : nm(a.attacker)}</span>
                {out && <button className="rounded p-1 hover:bg-white/10" title="Retreat: troops return home" onClick={() => game.retreat(a.id)}><Undo2 size={13} /></button>}
              </div>
              <div className="mt-0.5 flex justify-between text-[0.68rem] text-mute"><span>{fmt(a.troops)} troops</span><span>+{fmt(a.captured)} px</span></div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return <div className="flex justify-between gap-3 text-xs"><span className="text-mute">{k}</span><span className="font-bold tabular-nums">{v}</span></div>
}

function EmpireCard({ e, game }: { e: Empire; game: Game }) {
  const you = e.id === PLAYER_ID
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2"><Dot c={e.color} /><span className="text-base font-black">{e.name}</span>{you && <span className="label text-gold">You</span>}</div>
      <Row k="Land" v={`${fmt(e.pixels)} px · ${pct(e.pixels / game.world.landCount)}`} />
      <Row k="Population" v={fmt(e.pop)} />
      <Row k="Troops" v={fmt(e.troops)} />
      {you && <Row k="Gold" v={fmt(e.gold)} />}
      <Row k="Buildings" v={`${e.counts.city} cities · ${e.counts.factory} factories · ${e.counts.port} ports · ${e.counts.post} posts`} />
    </div>
  )
}

export function InfoPanel({ game }: { game: Game }) {
  const { selPixel: px, state } = game
  if (!px) return null
  const b = game.selected
  const owner = game.ownerAt(px.x, px.y)
  const land = game.isLand(px.x, px.y)
  const close = () => game.clearSelection()
  const mine = owner === PLAYER_ID
  const commit = game.commit()
  let body: ReactNode
  if (b) {
    const info = BUILDINGS[b.type]
    const Icon = ICON[b.type]
    const links = state.rails.filter((r) => (r.a === b.id || r.b === b.id) && !r.broken).length
    const own = b.owner === PLAYER_ID
    body = (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2"><Icon size={20} className="text-gold" /><span className="text-base font-black">{info.name}</span><Dot c={state.empires[b.owner].color} /></div>
        <div className="text-xs text-mute">{state.empires[b.owner].name}{own ? ' (you)' : ''}</div>
        <p className="text-xs leading-snug">{info.blurb}</p>
        {b.type === 'post' && <Row k="Range" v={`${B.POST_RADIUS}px (shown on map)`} />}
        {b.type === 'factory' && <Row k="Rail links" v={links} />}
        {b.type === 'port' && <Row k="Ships at sea" v={state.ships.filter((s) => s.from === b.id).length} />}
        {b.type === 'city' && <Row k="Max population" v={`+${fmt(B.CITY_POP)}`} />}
        {own && <button className="btn btn-red mt-1" onClick={() => game.demolish(b.id)}><Trash2 size={14} /> Demolish · +{Math.round(BUILDINGS[b.type].base * BUILDINGS[b.type].growth ** Math.max(0, state.empires[b.owner].counts[b.type] - 1) * B.DEMOLISH_REFUND)}g</button>}
        {!own && <button className="btn btn-green mt-1" disabled={commit < B.MIN_ATTACK} onClick={() => game.attackAt(px.x, px.y)}><Swords size={14} /> Attack · {fmt(commit)}</button>}
      </div>
    )
  } else if (!land) {
    body = <div className="text-sm font-black">Open water</div>
  } else {
    const status = owner < 0 ? 'Unclaimed' : game.contested(px.x, px.y, owner) ? 'Contested — front line' : mine ? 'Your territory' : 'Enemy territory'
    body = (
      <div className="flex flex-col gap-2">
        <div className={`label ${status.startsWith('Contested') ? 'text-blood' : mine ? 'text-teal' : owner < 0 ? 'text-mute' : 'text-gold'}`}>{status}</div>
        {owner >= 0 ? <EmpireCard e={state.empires[owner]} game={game} /> : <p className="text-xs text-mute">Free land. Expand into it to grow your population and income.</p>}
        {!mine && player(game) && (
          <button className="btn btn-green" disabled={commit < B.MIN_ATTACK} onClick={() => game.attackAt(px.x, px.y)}>
            <Swords size={14} /> {owner < 0 ? 'Expand here' : 'Attack'} · {fmt(commit)}
          </button>
        )}
      </div>
    )
  }
  return (
    <div className="panel pointer-events-auto pop-in w-60 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="label muted tabular-nums">{b ? 'Building' : 'Tile'} · {px.x}, {px.y}</span>
        <button className="rounded p-1 hover:bg-white/10" onClick={close} aria-label="Close"><X size={14} /></button>
      </div>
      {body}
    </div>
  )
}

const player = (g: Game) => g.player.alive

export function BuildBar({ game }: { game: Game }) {
  const p = game.player
  return (
    <div className="panel pointer-events-auto flex items-stretch gap-1.5 p-1.5">
      {BUILDING_TYPES.map((t) => {
        const info = BUILDINGS[t]
        const cost = costFor(game.state, PLAYER_ID, t)
        const Icon = ICON[t]
        const on = game.placing?.type === t
        const broke = p.gold < cost
        return (
          <div key={t} className="group relative">
            <button className="chip flex w-[5.2rem] flex-col items-center gap-0.5 py-1.5 sm:w-24" data-on={on} onClick={() => game.startPlacing(t)}>
              <Icon size={20} />
              <span className="text-[0.62rem] tracking-wider">{info.name.toUpperCase()}</span>
              <span className={`flex items-center gap-0.5 text-xs ${broke ? 'text-blood' : 'text-gold'}`}><Coins size={11} />{cost}</span>
              <span className="absolute right-1 top-0.5 text-[0.55rem] text-mute">{info.key}</span>
            </button>
            <div className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 hidden w-60 -translate-x-1/2 rounded-md border border-edge bg-[#201f23] p-3 shadow-xl group-hover:block">
              <div className="text-sm font-black">{info.name} <span className="text-gold">· {cost} gold</span></div>
              <p className="mt-1 text-xs leading-snug text-mute">{info.blurb}</p>
              <p className="mt-1 text-[0.65rem] font-bold text-mute">Owned: {p.counts[t]} · next costs {Math.round(cost * info.growth)}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function TroopBar({ game }: { game: Game }) {
  return (
    <div className="panel pointer-events-auto flex w-56 flex-col gap-1 px-3 py-2">
      <div className="flex items-baseline justify-between">
        <span className="label muted">Send</span>
        <span className="text-sm font-black tabular-nums text-teal">{game.troopPct}% · {fmt(game.commit())}</span>
      </div>
      <input type="range" min={5} max={100} step={5} value={game.troopPct} onChange={(e) => game.setTroopPct(+e.target.value)} />
      <div className="text-[0.62rem] leading-tight text-mute">Pick an enemy or free tile, then press Attack (or double-click). More troops capture faster.</div>
    </div>
  )
}

export function SpawnPanel({ game, onRandom }: { game: Game; onRandom: () => void }) {
  const placed = game.player.pixels > 0
  return (
    <div className="panel pointer-events-auto pop-in mx-auto flex flex-col items-center gap-2 px-5 py-3 text-center">
      <div className="text-lg font-black tracking-wide text-gold">CHOOSE YOUR STARTING LOCATION</div>
      <p className="max-w-md text-xs text-mute">Click any free land. {game.state.empires.length - 1} rival countries are already on the map. Near the coast means ports early; near rivals means a fight early; open land means room to grow.</p>
      <div className="flex gap-2">
        <button className="btn" onClick={onRandom}><Shuffle size={14} /> Random spot</button>
        <button className="btn btn-gold" disabled={!placed} onClick={() => game.begin()}><Play size={14} fill="currentColor" /> {placed ? 'Start (Enter)' : 'Pick a spot first'}</button>
      </div>
    </div>
  )
}

export function Feed({ game }: { game: Game }) {
  const now = game.state.time
  const items = game.feed.filter((f) => now - f.t < 45)
  if (!items.length) return null
  return (
    <ul className="flex w-60 flex-col gap-1">
      {items.map((f) => (
        <li key={f.id} className={`pop-in rounded-md bg-black/55 px-2.5 py-1 text-[0.7rem] font-bold ${f.tone === 'bad' ? 'text-red-300' : f.tone === 'good' ? 'text-green-200' : 'text-white/85'}`} style={{ opacity: 1 - Math.max(0, now - f.t - 30) / 15 }}>
          {f.text}
        </li>
      ))}
    </ul>
  )
}

export function ToastView({ game }: { game: Game }) {
  const t = game.toast
  if (!t) return null
  const tone = t.tone === 'bad' ? 'border-blood text-red-200' : t.tone === 'good' ? 'border-teal text-green-100' : 'border-edge'
  return <div key={t.id} className={`toast panel px-4 py-2 text-sm font-bold ${tone}`}>{t.text}</div>
}

export function Tooltip({ game, tip }: { game: Game; tip: { x: number; y: number; cx: number; cy: number } | null }) {
  if (!tip) return null
  const { x, y } = tip
  const land = game.isLand(x, y)
  const owner = land ? game.ownerAt(x, y) : -1
  const b = game.state.buildings.find((o) => (o.x - x) ** 2 + (o.y - y) ** 2 < 25)
  const label = b ? BUILDINGS[b.type].name : !land ? 'Open water' : owner < 0 ? 'Unclaimed land' : game.state.empires[owner].name
  const color = owner >= 0 ? game.state.empires[owner].color : '#8b90a3'
  return (
    <div className="pointer-events-none fixed z-20 rounded-md border border-edge bg-[#201f23] px-3 py-2 text-xs shadow-xl" style={{ left: Math.min(tip.cx + 14, window.innerWidth - 200), top: tip.cy + 14 }}>
      <div className="flex items-center gap-2 font-black">{land && <Dot c={color} />}{label}{b && owner >= 0 ? <span className="text-mute">· {game.state.empires[owner].name}</span> : null}</div>
      <div className="mt-0.5 font-bold text-mute">{game.spawning ? (land && owner < 0 ? 'Click to start here' : '') : owner === PLAYER_ID ? 'Your territory' : owner >= 0 ? (game.contested(x, y, owner) ? 'Contested' : 'Click for info · double-click to attack') : land ? 'Double-click to expand' : ''}</div>
    </div>
  )
}
