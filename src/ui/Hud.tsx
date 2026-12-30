import { ArrowUpCircle, Ban, BarChart3, Gift, Handshake, Hammer, Heart, Layers, Map as MapIcon, Megaphone, VenetianMask, Check, ChevronDown, ChevronUp, Coins, Crown, Locate, Menu, Minus, Pause, Play, Plus, Sailboat, Settings, Shuffle, Swords, Target, Trash2, UserPlus, Users, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { SPEEDS, type Game } from '../game/game'
import { B, BUILDINGS, RANKS, WEAPON_INFO, levelPower, type BuildingGroup } from '../sim/balance'
import { costFor, rangeOf } from '../sim/buildings'
import { MAP_LEGEND } from '../render/pixelView'
import { HILL_TIME, KINGSLAYER_KILLS } from '../sim/content'
import { blastRadius, weaponCost } from '../sim/missiles'
import { modeOf, winShare } from '../sim/modes'
import { traitOf } from '../sim/nation'
import { goalValue } from '../sim/goals'
import { PLAYER_ID } from '../sim/state'
import { BUILDING_TYPES, MAX_LEVEL, WEAPONS, type Empire, type Goal } from '../sim/types'
import { clock, fmt } from './format'
import { ICON, WICON } from './icons'
import { FxText } from './Nation'

const pct = (n: number) => (n * 100).toFixed(n < 0.1 ? 2 : 1) + '%'
const Dot = ({ c }: { c: string }) => <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px] ring-1 ring-black/40" style={{ background: c }} />

/** Rank insignia: chevrons, one per rank above Settlement. */
export function Chevrons({ n, size = 14 }: { n: number; size?: number }) {
  const rows = Math.min(n, 4)
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden className="shrink-0">
      <circle cx="10" cy="10" r="9.5" fill="#1b2a1a" stroke="#f2c14e" strokeWidth="1" />
      {Array.from({ length: rows }, (_, i) => {
        const y = 10 + (i - (rows - 1) / 2) * 3.6 + 1
        return <path key={i} d={`M5.5 ${y + 1.6} L10 ${y - 1.6} L14.5 ${y + 1.6}`} fill="none" stroke="#f2c14e" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      })}
      {n > 4 && <circle cx="10" cy="3.6" r="1.2" fill="#f2c14e" />}
    </svg>
  )
}

function Stat({ icon, value, sub, tone, title }: { icon: ReactNode; value: string; sub?: string; tone?: string; title: string }) {
  return (
    <div className="flex items-center gap-1.5" title={title}>
      <span className="text-mute">{icon}</span>
      <span className={`text-sm font-black tabular-nums ${tone ?? ''}`}>{value}</span>
      {sub && <span className="text-[0.66rem] font-bold tabular-nums text-mute">{sub}</span>}
    </div>
  )
}

export function TopBar({ game }: { game: Game }) {
  const p = game.player
  const share = p.pixels / game.world.landCount
  const next = RANKS[p.rank + 1]
  const prev = RANKS[p.rank].share
  const prog = next ? Math.max(0, Math.min(1, (share - prev) / (next.share - prev))) : 1
  return (
    <div className="panel pointer-events-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2">
      <div className="flex items-center gap-2 border-r border-white/10 pr-4" title={next ? `Next rank: ${next.name} at ${pct(next.share)} of the world (+${next.reward} gold)` : 'Top rank'}>
        <span className="h-7 w-1.5 rounded-sm" style={{ background: p.color }} />
        <div className="min-w-[6.5rem]">
          <div className="flex items-center gap-1.5 text-sm font-black leading-none"><Chevrons n={p.rank} />{RANKS[p.rank].name}</div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gold transition-[width] duration-500" style={{ width: `${prog * 100}%` }} /></div>
        </div>
      </div>
      <Stat icon={<Coins size={15} />} value={fmt(p.gold)} sub={`+${p.income.toFixed(1)}/s`} tone="text-gold" title="Gold and income per second (from workers, trade and factories)" />
      <Stat icon={<Swords size={15} />} value={fmt(p.troops)} sub={`/ ${fmt(p.troopCap)}`} tone="text-sky" title="Troops at home / training target (set by Army share)" />
      <Stat icon={<Users size={15} />} value={fmt(p.pop)} sub={`/ ${fmt(p.maxPop)}`} title="Population (troops included) / maximum" />
      <Stat icon={<Target size={15} />} value={pct(share)} sub={modeOf(game.state).share ? `win ${winShare(game.state) * 100}%` : ''} title="Share of all land" />
      <ModeClock game={game} />
    </div>
  )
}

/** Match time, plus whatever this mode counts. */
function ModeClock({ game }: { game: Game }) {
  const s = game.state, m = modeOf(s)
  const extra = m.limit ? `${clock(Math.max(0, m.limit - s.time))} left` : m.id === 'kingslayer' ? `${game.player.kills}/${KINGSLAYER_KILLS} crowns` : m.id === 'hill' ? `${s.hill?.held[PLAYER_ID] ?? 0}/${HILL_TIME} s on the hill` : ''
  return <span className="text-xs font-bold tabular-nums text-mute" title={`${m.name}: ${m.text}`}>{clock(s.time)}{extra && <span className="ml-2 text-gold">{extra}</span>}</span>
}

export function Controls({ game, onStats, onMenu, onFind, onZoom, onSettings, onMinimap, minimap }: { game: Game; onStats: () => void; onMenu: () => void; onFind: () => void; onZoom: (f: number) => void; onSettings: () => void; onMinimap: () => void; minimap: boolean }) {
  return (
    <div className="panel pointer-events-auto flex items-center gap-1 p-1">
      <button className="ibtn hidden sm:inline-grid" title="Zoom out (-)" onClick={() => onZoom(1 / 1.5)}><Minus size={15} /></button>
      <button className="ibtn hidden sm:inline-grid" title="Zoom in (+)" onClick={() => onZoom(1.5)}><Plus size={15} /></button>
      <button className="ibtn" title="Find my country (H)" onClick={onFind}><Locate size={15} /></button>
      <button className="ibtn hidden xl:inline-grid" title="Minimap (M)" data-on={minimap} onClick={onMinimap}><MapIcon size={15} /></button>
      <button className="ibtn gap-1 !inline-flex px-1.5 text-[0.62rem] font-black capitalize" title={`Map mode: ${game.mapMode} (V). ${MAP_LEGEND[game.mapMode] ?? 'Every country in its own colour.'}`} data-on={game.mapMode !== 'countries'} onClick={() => game.cycleMapMode()}><Layers size={15} />{game.mapMode !== 'countries' && game.mapMode}</button>
      <div className="mx-0.5 h-5 w-px bg-white/10" />
      <button className="ibtn" title="Pause (Space)" onClick={() => game.setPaused(!game.paused)}>{game.paused ? <Play size={15} /> : <Pause size={15} />}</button>
      {SPEEDS.map((s, i) => <button key={s} className="ibtn w-7 text-[0.7rem] font-black" title={`Speed ${s}× (${i + 1})`} data-on={!game.paused && game.speed === s} onClick={() => game.setSpeed(s)}>{s}×</button>)}
      <div className="mx-0.5 h-5 w-px bg-white/10" />
      <button className="ibtn" title="World stats (Tab)" onClick={onStats}><BarChart3 size={15} /></button>
      <button className="ibtn" title="Settings" onClick={onSettings}><Settings size={15} /></button>
      <button className="ibtn" title="Menu (Esc)" onClick={onMenu}><Menu size={15} /></button>
    </div>
  )
}

/** Phones start with the side panels folded. */
const ROOMY = window.innerWidth >= 768

export function Leaderboard({ game, onFly }: { game: Game; onFly: (x: number, y: number) => void }) {
  const [open, setOpen] = useState(ROOMY)
  const { state, world } = game
  const ranked = [...state.empires].filter((e) => e.alive).sort((a, b) => b.pixels - a.pixels)
  const top = ranked.slice(0, 5)
  const myRank = ranked.indexOf(game.player) + 1
  if (!top.includes(game.player) && game.player.alive) top.push(game.player)
  return (
    <div className="panel pointer-events-auto w-[10.6rem] px-2.5 py-2 sm:w-56">
      <button className="flex w-full items-center justify-between" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="label muted">Leaderboard · {ranked.length} alive</span>
        {open ? <ChevronUp size={14} className="text-mute" /> : <ChevronDown size={14} className="text-mute" />}
      </button>
      <div className="relative mt-1.5 h-2 overflow-hidden rounded-full bg-black/50" title={modeOf(state).share ? `Victory at ${winShare(state) * 100}% of the world` : modeOf(state).text}>
        <div className="absolute inset-y-0 left-0 flex">
          {ranked.slice(0, 10).map((e) => <div key={e.id} style={{ width: `${(e.pixels / world.landCount) * 100}%`, background: e.color }} />)}
        </div>
        {modeOf(state).share && <div className="absolute inset-y-0 w-0.5 bg-gold" style={{ left: `${winShare(state) * 100}%` }} />}
      </div>
      {open && (
        <ul className="mt-1.5 flex flex-col">
          {top.map((e) => {
            const r = ranked.indexOf(e) + 1
            return (
              <li key={e.id}>
                <button className={`flex w-full items-center gap-2 rounded px-1.5 py-[3px] text-left text-xs font-bold transition-colors hover:bg-white/8 ${e.id === PLAYER_ID ? 'bg-sky/10 text-sky' : ''}`}
                  onClick={() => { game.selEmpire = e.id; game.notify(); onFly(e.sx / Math.max(1, e.pixels), e.sy / Math.max(1, e.pixels)) }}>
                  <span className="w-4 text-right text-[0.62rem] tabular-nums text-mute">{r}</span>
                  <Dot c={e.color} />
                  <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  {game.pactWith(e.id)?.ally ? <Heart size={12} className="text-teal" aria-label="Ally" /> : game.atPeace(e.id) && <Handshake size={12} className="text-teal" aria-label="Peace treaty" />}
                  {r === 1 && <Crown size={11} className="text-gold" />}
                  <span className="tabular-nums text-mute">{pct(e.pixels / world.landCount)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {!open && game.player.alive && <div className="mt-1 text-[0.7rem] font-bold text-sky">You are #{myRank}</div>}
    </div>
  )
}

function goalProgress(g: Goal, e: Empire, game: Game) {
  const v = goalValue(g, e, game.world, game.state)
  const f = Math.max(0, Math.min(1, v / g.target))
  const label = g.kind === 'share' ? `${pct(v)} / ${pct(g.target)}` : `${fmt(Math.min(v, g.target))} / ${fmt(g.target)}`
  return { f, label }
}

export function Objectives({ game }: { game: Game }) {
  const [open, setOpen] = useState(ROOMY)
  const goals = game.state.goals
  if (!goals.length || !game.player.alive) return null
  return (
    <div className="panel pointer-events-auto w-[10.6rem] px-2.5 py-2 sm:w-56">
      <button className="flex w-full items-center justify-between" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="label muted">Objectives · {game.state.goalsDone} done</span>
        {open ? <ChevronUp size={14} className="text-mute" /> : <ChevronDown size={14} className="text-mute" />}
      </button>
      {open && (
        <ul className="mt-1.5 flex flex-col gap-1.5">
          {goals.map((g) => {
            const { f, label } = goalProgress(g, game.player, game)
            return (
              <li key={g.id} className={`goal rounded-md px-2 py-1.5 ${g.done ? 'goal-done' : 'bg-white/[0.03]'}`}>
                <div className="flex items-start gap-1.5 text-[0.72rem] font-bold leading-tight">
                  {g.done ? <Check size={13} className="mt-px shrink-0 text-teal" /> : <span className="mt-[3px] h-2 w-2 shrink-0 rounded-full border border-mute" />}
                  <span className="flex-1">{g.text}</span>
                  <span className="flex shrink-0 items-center gap-0.5 text-gold"><Coins size={10} />{g.reward}</span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10"><div className={`h-full rounded-full transition-[width] duration-500 ${g.done ? 'bg-teal' : 'bg-gold'}`} style={{ width: `${(g.done ? 1 : f) * 100}%` }} /></div>
                  <span className="text-[0.6rem] font-bold tabular-nums text-mute">{label}</span>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Active fronts and boats as compact pills above the dock, like a tray. */
export function Fronts({ game, onFly }: { game: Game; onFly: (x: number, y: number) => void }) {
  const { state } = game
  const fronts = state.attacks.filter((a) => a.attacker === PLAYER_ID || a.target === PLAYER_ID)
  const boats = state.boats.filter((b) => b.owner === PLAYER_ID || b.target === PLAYER_ID)
  if (!fronts.length && !boats.length) return null
  const nm = (id: number) => (id < 0 ? 'Unclaimed land' : state.empires[id].name)
  return (
    <div className="pointer-events-auto flex max-w-[min(56rem,96vw)] flex-wrap justify-center gap-1.5">
      {fronts.map((a) => {
        const out = a.attacker === PLAYER_ID
        return (
          <div key={a.id} className={`pill pop-in ${out ? '' : 'pill-bad'}`}>
            <button className="flex items-center gap-1.5" title="Show on map" onClick={() => a.lx >= 0 && onFly(a.lx, a.ly)}>
              <Swords size={12} className={out ? 'text-sky' : 'text-blood'} />
              <span className="tabular-nums">{fmt(a.troops)}</span>
              <span className="max-w-[9rem] truncate font-semibold text-white/75">{out ? nm(a.target) : `${nm(a.attacker)} attacking`}</span>
            </button>
            {out && <button className="-mr-1 rounded-full p-0.5 hover:bg-white/15" title="Retreat: surviving troops return home" onClick={() => game.retreat(a.id)}><X size={12} /></button>}
          </div>
        )
      })}
      {boats.map((b) => {
        const out = b.owner === PLAYER_ID
        return (
          <button key={b.id} className={`pill pop-in ${out ? '' : 'pill-bad'}`} title="Show on map" onClick={() => onFly(b.x, b.y)}>
            <Sailboat size={12} className={out ? 'text-sky' : 'text-blood'} />
            <span className="tabular-nums">{fmt(b.troops)}</span>
            <span className="max-w-[9rem] truncate font-semibold text-white/75">{out ? `to ${nm(b.target)}` : `${nm(b.owner)} by sea`}</span>
            <span className="tabular-nums text-mute">{Math.round((b.dist / b.len) * 100)}%</span>
          </button>
        )
      })}
    </div>
  )
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return <div className="flex justify-between gap-3 text-xs"><span className="text-mute">{k}</span><span className="font-bold tabular-nums">{v}</span></div>
}

function EmpireCard({ e, game }: { e: Empire; game: Game }) {
  const you = e.id === PLAYER_ID
  const me = game.player
  const odds = !you && e.troops > 0 ? game.commit() / e.troops : 0
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2"><Dot c={e.color} /><span className="truncate text-base font-black">{e.name}</span>{e.rank > 0 && <Chevrons n={e.rank} />}</div>
      {!you && <div className="text-[0.7rem] italic text-mute">{game.persona(e.id).label}: {game.persona(e.id).blurb}</div>}
      <Row k="Land" v={`${fmt(e.pixels)} px · ${pct(e.pixels / game.world.landCount)}`} />
      <Row k="Troops" v={<span className={!you && me.troops > 0 ? (e.troops > me.troops * 1.5 ? 'text-blood' : e.troops < me.troops * 0.6 ? 'text-teal' : '') : ''}>{fmt(e.troops)}</span>} />
      <Row k="Population" v={fmt(e.pop)} />
      {you && <Row k="Gold" v={fmt(e.gold)} />}
      {e.kills > 0 && <Row k="Countries destroyed" v={e.kills} />}
      <Row k="Technologies" v={e.techs.length} />
      {traitOf(e.trait) && <div className="text-xs" title="National trait"><span className="font-black">{traitOf(e.trait)!.name}</span><FxText fx={traitOf(e.trait)!.fx} /></div>}
      <div className="flex flex-wrap gap-x-2.5 gap-y-1 pt-0.5">
        {BUILDING_TYPES.filter((t) => e.counts[t] > 0).map((t) => { const I = ICON[t]; return <span key={t} title={BUILDINGS[t].name} className="flex items-center gap-1 text-[0.68rem] font-bold tabular-nums"><I size={12} className="text-mute" />{e.counts[t]}</span> })}
      </div>
      {!you && <Relations e={e} game={game} />}
      {!you && <Diplomacy e={e} game={game} />}
      {!you && odds > 0 && !game.atPeace(e.id) && <div className={`text-[0.68rem] font-bold ${odds >= 1.5 ? 'text-teal' : odds >= 0.7 ? 'text-gold' : 'text-blood'}`}>{odds >= 1.5 ? 'Your strike force outnumbers them' : odds >= 0.7 ? 'Even fight: expect heavy losses' : 'They badly outnumber your strike force'}</div>}
    </div>
  )
}

/** What you can do with a country besides fighting it. */
function Relations({ e, game }: { e: Empire; game: Game }) {
  const p = game.player, pact = game.pactWith(e.id)
  const o = Math.round(e.opinion), banned = game.state.embargo.includes(e.id)
  const allies = game.state.pacts.some((q) => q.ally && (q.a === PLAYER_ID || q.b === PLAYER_ID) && q.a !== e.id && q.b !== e.id)
  const Mini = ({ icon, label, title, onClick, off }: { icon: ReactNode; label: string; title: string; onClick: () => void; off?: boolean }) => <button className="btn gap-1 px-1.5 py-1.5 text-[0.6rem] tracking-normal" title={title} disabled={off} onClick={onClick}>{icon}{label}</button>
  return (
    <div className="mt-1 flex flex-col gap-1">
      <Row k="Opinion of you" v={<span className={o > 15 ? 'text-teal' : o < -15 ? 'text-blood' : ''}>{o > 0 ? '+' : ''}{o}</span>} />
      <div className="grid grid-cols-2 gap-1">
        {Mini({ icon: <Gift size={12} />, label: `Gift ${fmt(p.gold * 0.2)}g`, title: 'Send 20% of your gold. Raises their opinion of you.', off: p.gold < 50, onClick: () => game.gift(e.id, 'gold') })}
        {Mini({ icon: <Gift size={12} />, label: `Send ${fmt(p.troops * 0.2)} men`, title: 'Give 20% of your troops at home. Raises their opinion of you.', off: p.troops < 50, onClick: () => game.gift(e.id, 'troops') })}
        {pact && !pact.ally && Mini({ icon: <Heart size={12} />, label: `Ally ${Math.round(game.allyOdds(e.id) * 100)}%`, title: `Allies march when you are attacked. Needs an opinion of ${B.ALLY_OPINION} or more.`, onClick: () => game.proposeAlliance(e.id) })}
        {!pact && Mini({ icon: <Megaphone size={12} />, label: 'Tribute', title: 'Demand 30% of their gold. Works on countries much weaker than you; they will resent it.', onClick: () => game.demandTribute(e.id) })}
        {!pact && allies && Mini({ icon: <Swords size={12} />, label: 'Call allies', title: 'Your allies who border this country attack it.', onClick: () => game.callAllies(e.id) })}
        {Mini({ icon: <Ban size={12} />, label: banned ? 'Lift embargo' : 'Embargo', title: 'No trade ships between your ports and theirs.', onClick: () => game.toggleEmbargo(e.id) })}
        {Mini({ icon: <VenetianMask size={12} />, label: 'Spy', title: 'Open spy operations (O)', onClick: () => game.onPanel?.('spies') })}
      </div>
    </div>
  )
}

function Diplomacy({ e, game }: { e: Empire; game: Game }) {
  const pact = game.pactWith(e.id)
  if (pact) {
    const px = game.selPixel
    return (
      <div className="mt-1 flex flex-col gap-1.5 rounded-md border border-teal/30 bg-teal/10 p-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-teal">{pact.ally ? <Heart size={14} /> : <Handshake size={14} />} {pact.ally ? 'Alliance' : 'Peace treaty'} · {Math.ceil(pact.until - game.state.time)} s left</div>
        <button className="btn btn-red py-1.5 text-[0.68rem]" title="Breaking a treaty makes them far less willing to trust you again" onClick={() => game.betray(e.id, px?.x ?? -1, px?.y ?? -1)}><Swords size={13} /> Break treaty &amp; attack</button>
      </div>
    )
  }
  const odds = game.peaceOdds(e.id)
  const word = odds >= 0.6 ? 'likely' : odds >= 0.3 ? 'maybe' : 'unlikely'
  return (
    <div className="mt-1 flex flex-col gap-0.5">
      <button className="btn whitespace-nowrap py-1.5 text-[0.68rem]" title={`Asks for ${B.PACT_TIME} s of peace. They decide based on your army, their wars and their temperament.`} onClick={() => game.proposePeace(e.id)}>
        <Handshake size={14} /> Propose peace
      </button>
      <span className="text-center text-[0.62rem] font-bold text-mute">Acceptance: <span className={odds >= 0.6 ? 'text-teal' : odds >= 0.3 ? 'text-gold' : 'text-blood'}>{word}</span></span>
    </div>
  )
}

/** An AI asking the player for peace: answer before it lapses. */
export function OfferCard({ game }: { game: Game }) {
  const o = game.offer
  if (!o) return null
  const e = game.state.empires[o.from]
  const left = Math.max(0, Math.ceil(o.until - game.state.time))
  return (
    <div key={o.from} className="panel pop-in pointer-events-auto mx-auto flex items-center gap-3 border border-teal/40 px-3 py-2">
      <Handshake size={18} className="text-teal" />
      <div className="text-xs">
        <div className="flex items-center gap-1.5 font-black"><Dot c={e.color} />{e.name} proposes peace</div>
        <div className="font-bold text-mute">{B.PACT_TIME} s without attacks either way · army {fmt(e.troops + e.away)} · {left} s to answer</div>
      </div>
      <button className="btn btn-green px-3 py-1.5 text-[0.68rem]" onClick={() => game.answerOffer(true)}>Accept</button>
      <button className="btn px-3 py-1.5 text-[0.68rem]" onClick={() => game.answerOffer(false)}>Decline</button>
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
  const sea = land && !mine && game.overseas(px.x, px.y)
  const go = (label: string) => owner >= 0 && game.atPeace(owner) ? null : (
    <button className="btn btn-go mt-1" disabled={commit < (sea ? B.BOAT_MIN : B.MIN_ATTACK)} onClick={() => game.attackAt(px.x, px.y)}>
      {sea ? <Sailboat size={14} /> : <Swords size={14} />} {sea ? 'Invade by boat' : label} · {fmt(commit)}
    </button>
  )
  let body: ReactNode
  if (b) {
    const info = BUILDINGS[b.type]
    const Icon = ICON[b.type]
    const links = state.rails.filter((r) => (r.a === b.id || r.b === b.id) && !r.broken).length
    const own = b.owner === PLAYER_ID
    body = (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2"><Icon size={18} className="text-gold" /><span className="text-base font-black">{info.name}</span><span className="rounded bg-gold/15 px-1.5 text-[0.66rem] font-black text-gold">Lv {b.level}</span><Dot c={state.empires[b.owner].color} /></div>
        <div className="text-xs text-mute">{own ? 'Yours' : state.empires[b.owner].name}</div>
        <p className="text-xs leading-snug text-white/80">{info.blurb}</p>
        {b.off > state.time && <p className="text-xs font-black text-[#7fd3ff]">Knocked out for {Math.ceil(b.off - state.time)} s</p>}
        {info.fx && <FxText fx={info.fx} n={levelPower(b.level)} />}
        {(b.type === 'post' || b.type === 'fortress') && <Row k="Range" v={`${Math.round(rangeOf(state, b.owner, b.type, b.level))}px (shown on map)`} />}
        {b.type === 'sam' && <Row k="Cover" v={`${Math.round(rangeOf(state, b.owner, 'sam', b.level))}px · ${b.nextShot > state.time ? `reloading ${Math.ceil(b.nextShot - state.time)} s` : 'ready'}`} />}
        {b.type === 'silo' && <Row k="Silo" v={b.nextShot > state.time ? `reloading ${Math.ceil(b.nextShot - state.time)} s` : 'ready to launch'} />}
        {b.type === 'factory' && <Row k="Rail links" v={links} />}
        {b.type === 'port' && <Row k="Trade ships at sea" v={state.ships.filter((s) => s.from === b.id).length} />}
        {b.type === 'city' && <Row k="Max population" v={`+${fmt(B.CITY_POP * levelPower(b.level) * state.empires[b.owner].mods.city * state.empires[b.owner].mods.pop)}`} />}
        {own && b.level < MAX_LEVEL && <button className="btn btn-gold mt-1" disabled={game.player.gold < game.upgradeCost(b)} title={`Each level adds ${B.LEVEL_POWER * 100}% of the building's effect (.)`} onClick={() => game.upgrade(b.id)}><ArrowUpCircle size={14} /> Level {b.level + 1} · {fmt(game.upgradeCost(b))} gold</button>}
        {own && <button className="btn btn-red mt-1" onClick={() => game.demolish(b.id)}><Trash2 size={14} /> Demolish · +{Math.round(BUILDINGS[b.type].base * BUILDINGS[b.type].growth ** Math.max(0, state.empires[b.owner].counts[b.type] - 1) * B.DEMOLISH_REFUND)} gold</button>}
        {!own && game.player.alive && go('Attack')}
      </div>
    )
  } else if (!land) {
    body = <div className="text-sm font-black">Open water</div>
  } else {
    const contested = owner >= 0 && game.contested(px.x, px.y, owner)
    const status = owner < 0 ? 'Unclaimed land' : contested ? 'Front line' : mine ? 'Your territory' : 'Foreign territory'
    body = (
      <div className="flex flex-col gap-2">
        <div className={`label ${contested ? 'text-blood' : mine ? 'text-sky' : owner < 0 ? 'text-mute' : 'text-gold'}`}>{status}</div>
        {owner >= 0 ? <EmpireCard e={state.empires[owner]} game={game} /> : <p className="text-xs text-mute">Free land. Settling it is cheap and grows your population and income.</p>}
        {!mine && game.player.alive && go(owner < 0 ? 'Expand here' : 'Attack')}
      </div>
    )
  }
  return (
    <div className="panel pointer-events-auto pop-in w-60 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="label muted tabular-nums">{b ? 'Building' : 'Location'} · {px.x}, {px.y}</span>
        <button className="rounded p-1 hover:bg-white/10" onClick={close} aria-label="Close"><X size={14} /></button>
      </div>
      {body}
    </div>
  )
}

export function BuildBar({ game, group }: { game: Game; group: BuildingGroup }) {
  const p = game.player
  return (
    <div className="flex flex-wrap items-stretch justify-center gap-1 sm:justify-start">
      {BUILDING_TYPES.filter((t) => BUILDINGS[t].group === group).map((t) => {
        const info = BUILDINGS[t]
        const cost = costFor(game.state, PLAYER_ID, t)
        const Icon = ICON[t]
        const on = game.placing?.type === t
        const broke = p.gold < cost
        return (
          <div key={t} className="group relative">
            <button className="dock-btn" data-on={on} aria-label={`Build ${info.name}${info.key ? ` (${info.key})` : ''}`} onClick={() => game.startPlacing(t)}>
              <Icon size={17} />
              <span className={`flex items-center gap-0.5 text-[0.66rem] font-black tabular-nums ${broke ? 'text-blood' : 'text-gold'}`}>{fmt(cost)}</span>
              <span className="absolute right-1 top-0.5 text-[0.5rem] font-black text-mute">{info.key}</span>
              {p.counts[t] > 0 && <span className="absolute left-1 top-0.5 text-[0.5rem] font-black text-white/60">{p.counts[t]}</span>}
            </button>
            <div className="tip bottom-full left-1/2 mb-2 w-60 -translate-x-1/2 group-hover:block">
              <div className="text-sm font-black">{info.name} <span className="text-gold">· {fmt(cost)} gold</span></div>
              <p className="mt-1 text-xs leading-snug text-mute">{info.blurb}</p>
              {info.fx && <div className="mt-1"><FxText fx={info.fx} /><p className="text-[0.62rem] font-bold text-mute">each, up to {info.cap} levels' worth</p></div>}
              <p className="mt-1 text-[0.65rem] font-bold text-mute">Owned: {p.counts[t]} · next costs {fmt(Math.round(cost * info.growth))}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/**
 * The army dock: how much of the population serves (training target vs income), how much of the
 * army each order sends, and mercenaries for gold.
 */
export function ArmyDock({ game }: { game: Game }) {
  const p = game.player
  const offer = game.hireOffer
  const share = Math.round(p.armyShare * 100)
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <label className="flex min-w-0 flex-1 flex-col sm:w-36 sm:flex-none gap-0.5" title="Army share: the part of your population kept under arms. Higher trains more troops; the rest work and pay taxes.">
        <span className="flex items-baseline justify-between"><span className="label muted">Army</span><span className="text-xs font-black tabular-nums text-sky">{share}%</span></span>
        <input type="range" min={10} max={70} step={5} value={share} onChange={(e) => game.setArmyShare(+e.target.value / 100)} aria-label="Army share" />
        <span className="text-[0.58rem] font-bold text-mute">{share <= 25 ? 'Economy first' : share >= 50 ? 'War footing' : 'Balanced'}</span>
      </label>
      <label className="flex min-w-0 flex-1 flex-col sm:w-36 sm:flex-none gap-0.5" title="Troops sent with each attack or boat">
        <span className="flex items-baseline justify-between"><span className="label muted">Send</span><span className="whitespace-nowrap text-[0.66rem] font-black tabular-nums text-sky sm:text-xs">{game.troopPct}% · {fmt(game.commit())}</span></span>
        <input type="range" min={5} max={100} step={5} value={game.troopPct} onChange={(e) => game.setTroopPct(+e.target.value)} aria-label="Troops to send" />
        <span className="text-[0.58rem] font-bold text-mute">Boats {game.boatsOut}/{game.boatCap}</span>
      </label>
      <div className="group relative">
        <button className="dock-btn w-12! shrink-0 sm:w-16!" disabled={offer.troops < 10 || p.gold < offer.cost} onClick={() => game.hire()} aria-label="Hire mercenaries">
          <UserPlus size={16} />
          <span className="text-[0.62rem] font-black tabular-nums text-gold">{fmt(offer.cost)}</span>
        </button>
        <div className="tip bottom-full left-1/2 mb-2 w-56 -translate-x-1/2 group-hover:block">
          <div className="text-sm font-black">Hire mercenaries</div>
          <p className="mt-1 text-xs leading-snug text-mute">{offer.troops >= 10 ? `+${fmt(offer.troops)} troops right now for ${fmt(offer.cost)} gold.` : 'Your army is already as big as your people allow.'} Mercenaries are expensive; use them to win a decisive battle.</p>
        </div>
      </div>
    </div>
  )
}

/** Silo launches. Each button arms a weapon; the next map click fires it. */
export function WeaponBar({ game }: { game: Game }) {
  const p = game.player
  const wait = game.siloWait
  return (
    <div className="flex flex-wrap items-stretch justify-center gap-1 sm:justify-start">
      {WEAPONS.map((wp) => {
        const info = WEAPON_INFO[wp]
        const Icon = WICON[wp]
        const on = game.aiming?.weapon === wp
        const cost = weaponCost(game.state, PLAYER_ID, wp)
        const broke = p.gold < cost
        const off = !p.counts.silo
        return (
          <div key={wp} className="group relative">
            <button className={`dock-btn ${off ? 'opacity-40' : ''}`} data-on={on} aria-label={`Launch ${info.name}${info.key ? ` (${info.key})` : ''}`} onClick={() => game.startAiming(wp)}>
              <Icon size={17} style={{ color: info.tint ?? (info.size ? '#c8ff4a' : undefined) }} />
              <span className={`text-[0.66rem] font-black tabular-nums ${broke ? 'text-blood' : 'text-gold'}`}>{fmt(cost)}</span>
              <span className="absolute right-1 top-0.5 text-[0.5rem] font-black text-mute">{info.key}</span>
              {!off && wait > 0 && <span className="absolute inset-x-1 bottom-0.5 h-0.5 rounded bg-white/15"><span className="block h-full rounded bg-white/60" style={{ width: `${Math.max(0, 100 - (wait / (B.SILO_RELOAD * p.mods.reload)) * 100)}%` }} /></span>}
            </button>
            <div className="tip bottom-full left-1/2 mb-2 w-64 -translate-x-1/2 group-hover:block">
              <div className="text-sm font-black">{info.name} <span className="text-gold">· {fmt(cost)} gold</span></div>
              <p className="mt-1 text-xs leading-snug text-mute">{info.blurb}</p>
              <p className="mt-1 text-[0.65rem] font-bold text-mute">Radius {blastRadius(game.state, PLAYER_ID, wp)}px · {info.hit ? `an air defence shot stops it ${Math.round((info.hit / p.mods.dodge) * 100)}% of the time` : 'cannot be intercepted'}</p>
              <p className="mt-1 text-[0.65rem] font-bold text-gold">{off ? 'Needs a missile silo (S)' : wait > 0 ? `Silos ready in ${Math.ceil(wait)} s` : 'Ready to launch'}</p>
            </div>
          </div>
        )
      })}
    </div>
  )
}

const TABS = ['Economy', 'Military', 'Strategic', 'Missiles'] as const

export function Dock({ game }: { game: Game }) {
  const p = game.player
  const [tab, setTab] = useState<(typeof TABS)[number]>('Economy')
  // A hotkey or an armed weapon brings its own tab forward.
  const active = game.placing ? BUILDINGS[game.placing.type].group : game.aiming ? 'Missiles' : tab
  return (
    <div className="panel pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-2 px-3 py-2">
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <ArmyDock game={game} />
        <button className="dock-btn w-12! shrink-0 sm:w-16!" disabled={p.troops < B.MIN_ATTACK} title="Send troops into all free land on your border (Enter)" onClick={() => game.expand()}><Hammer size={16} /><span className="text-[0.6rem] font-black text-mute">Expand</span></button>
      </div>
      <div className="hidden h-9 w-px bg-white/10 xl:block" />
      <div className="flex min-w-0 flex-col gap-1 xl:min-w-[39.9rem]">
        <div className="flex gap-1" role="tablist">
          {TABS.map((t) => <button key={t} role="tab" aria-selected={active === t} className="ibtn !h-5 flex-1 px-2 text-[0.62rem] font-black" data-on={active === t} onClick={() => { game.cancelPlacing(); game.cancelAiming(); setTab(t) }}>{t}</button>)}
        </div>
        {active === 'Missiles' ? <WeaponBar game={game} /> : <BuildBar game={game} group={active} />}
      </div>
    </div>
  )
}

export function SpawnPanel({ game, onRandom }: { game: Game; onRandom: () => void }) {
  const placed = game.player.pixels > 0
  return (
    <div className="panel pointer-events-auto pop-in mx-auto flex flex-col items-center gap-2 px-5 py-3 text-center">
      <div className="text-base font-black tracking-wide text-gold">CHOOSE YOUR STARTING LOCATION</div>
      <p className="max-w-md text-xs text-mute">Click any free land. {game.state.empires.length - 1} rival countries are already on the map. Coasts mean ports and boats early, rivals nearby mean a fight early, open land means room to grow.</p>
      <div className="flex gap-2">
        <button className="btn" onClick={onRandom}><Shuffle size={14} /> Random spot</button>
        <button className="btn btn-gold" disabled={!placed} onClick={() => game.begin()}><Play size={14} fill="currentColor" /> {placed ? 'Start (Enter)' : 'Pick a spot first'}</button>
      </div>
    </div>
  )
}

export function Feed({ game, onFly }: { game: Game; onFly: (x: number, y: number) => void }) {
  const now = game.state.time
  const items = game.feed.filter((f) => now - f.t < 40).slice(0, 5)
  if (!items.length) return null
  const tone = (t: string) => (t === 'bad' ? 'border-l-blood text-red-200' : t === 'good' ? 'border-l-teal text-green-100' : t === 'gold' ? 'border-l-gold text-amber-100' : 'border-l-white/20 text-white/80')
  return (
    <ul className="flex w-56 flex-col gap-1">
      {items.map((f) => (
        <li key={f.id} className="pop-in" style={{ opacity: 1 - Math.max(0, now - f.t - 28) / 12 }}>
          <button className={`pointer-events-auto w-full rounded-r-md border-l-2 bg-black/60 px-2 py-1 text-left text-[0.68rem] font-bold leading-snug ${tone(f.tone)} ${f.x !== undefined ? 'hover:bg-black/65' : 'cursor-default'}`}
            onClick={() => f.x !== undefined && onFly(f.x, f.y!)}>
            {f.text}
          </button>
        </li>
      ))}
    </ul>
  )
}

export function BannerView({ game, onFly }: { game: Game; onFly: (x: number, y: number) => void }) {
  const b = game.banners[0]
  if (!b) return null
  const ring = b.tone === 'gold' ? 'border-gold/60' : b.tone === 'bad' ? 'border-blood/60' : b.tone === 'good' ? 'border-teal/60' : 'border-white/20'
  return (
    <button key={b.id} className={`banner panel pointer-events-auto mx-auto flex items-center gap-3 border px-4 py-2 ${ring}`} onClick={() => b.x !== undefined && onFly(b.x, b.y!)}>
      <span className={`grid h-8 w-8 place-items-center rounded-full text-base ${b.tone === 'gold' ? 'bg-gold/20 text-gold' : 'bg-white/10'}`}>{b.icon}</span>
      <span className="text-left">
        <span className="block text-sm font-black tracking-wide">{b.title}</span>
        <span className="block text-[0.7rem] font-bold text-mute">{b.sub}</span>
      </span>
    </button>
  )
}

export function ToastView({ game }: { game: Game }) {
  const t = game.toast
  if (!t) return null
  const tone = t.tone === 'bad' ? 'border-blood/70 text-red-100' : t.tone === 'good' ? 'border-teal/70 text-green-50' : 'border-white/15'
  return <div key={t.id} className={`toast panel px-3.5 py-1.5 text-xs font-bold ${tone}`}>{t.text}</div>
}

export interface Tip { x: number; y: number; cx: number; cy: number }

/** Owns its position, so moving the mouse re-renders this and not the whole HUD. */
export function Tooltip({ game, bind }: { game: Game; bind: (set: (t: Tip | null) => void) => void }) {
  const [tip, setTip] = useState<Tip | null>(null)
  useEffect(() => bind(setTip), [bind])
  if (!tip || game.paused) return null
  const { x, y } = tip
  const land = game.isLand(x, y)
  const owner = land ? game.ownerAt(x, y) : -1
  const b = game.state.buildings.find((o) => (o.x - x) ** 2 + (o.y - y) ** 2 < 25)
  const e = owner >= 0 ? game.state.empires[owner] : null
  const label = b ? BUILDINGS[b.type].name : !land ? 'Open water' : e ? e.name : 'Unclaimed land'
  const color = e ? e.color : '#8b90a3'
  let hint = ''
  if (game.spawning) hint = land && owner < 0 ? 'Click to start here' : ''
  else if (owner === PLAYER_ID) hint = 'Your territory · click for info'
  else if (land) {
    const sea = game.overseas(x, y)
    const pact = owner >= 0 ? game.pactWith(owner) : undefined
    hint = pact ? `Peace treaty · ${Math.ceil(pact.until - game.state.time)} s left` : owner >= 0 && game.contested(x, y, owner) ? 'Front line · click to reinforce' : `Click to ${sea ? 'invade by boat' : owner < 0 ? 'expand' : 'attack'} · right-click for info`
  }
  return (
    <div className="pointer-events-none fixed z-20 rounded-md border border-white/10 bg-[#15161d]/95 px-2.5 py-1.5 text-xs shadow-xl" style={{ left: Math.min(tip.cx + 14, window.innerWidth - 220), top: Math.min(tip.cy + 14, window.innerHeight - 60) }}>
      <div className="flex items-center gap-2 font-black">{land && <Dot c={color} />}{label}{b && e ? <span className="text-mute">· {e.name}</span> : null}</div>
      {e && owner !== PLAYER_ID && !game.spawning && <div className="mt-0.5 font-bold tabular-nums text-white/70">{fmt(e.troops)} troops · {pct(e.pixels / game.world.landCount)}</div>}
      {hint && <div className="mt-0.5 font-bold text-mute">{hint}</div>}
    </div>
  )
}
