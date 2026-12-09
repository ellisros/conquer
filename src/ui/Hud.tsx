import { BarChart3, Building2, Castle, Coins, Crown, Menu, Pause, Play, Ship, Swords, Timer, Undo2, Users, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { SPEEDS, type Game } from '../game/game'
import { B, cityCost, defenceMul, fortCost, maxPopOf } from '../sim/balance'
import { PLAYER_ID } from '../sim/state'
import type { EmpireStats } from '../sim/types'
import { clock, fmt } from './format'

interface P { game: Game; stats: EmpireStats[] }

const pct = (n: number) => (n * 100).toFixed(n < 0.1 ? 2 : 1) + '%'

export function TopBar({ game, stats }: P) {
  const { state } = game
  const ranked = state.empires.map((e, i) => ({ e, s: stats[i] })).sort((a, b) => b.s.share - a.s.share)
  const me = stats[PLAYER_ID]
  const rival = ranked.find((r) => r.e.id !== PLAYER_ID)
  const leader = ranked[0]
  return (
    <div className="panel pointer-events-auto flex items-center gap-4 px-4 py-2.5 sm:gap-6">
      <div className="shrink-0">
        <div className="label muted flex items-center gap-1.5"><Timer size={13} /> Match time</div>
        <div className="text-2xl font-black leading-tight tabular-nums">{clock(state.time)}</div>
      </div>
      <div className="h-10 w-px bg-white/10" />
      <div className="min-w-0 flex-1 sm:w-72 sm:flex-none md:w-96">
        <div className="label muted mb-1.5">World control</div>
        <div className="relative h-3.5 overflow-hidden rounded-sm bg-black/60">
          <div className="absolute inset-y-0 right-0 bg-gold/20" style={{ left: `${B.WIN_SHARE * 100}%` }} />
          <div className="absolute inset-y-0 left-0 flex">
            {ranked.filter((r) => r.s.share > 0).slice(0, 8).map((r) => (
              <div key={r.e.id} style={{ width: `${r.s.share * 100}%`, background: r.e.color }} />
            ))}
          </div>
          <div className="absolute inset-y-0 w-0.5 bg-gold" style={{ left: `${B.WIN_SHARE * 100}%` }} />
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3 text-xs font-bold">
          <span className="flex items-center gap-1.5"><i className="inline-block size-2.5 rounded-full" style={{ background: state.empires[PLAYER_ID].color }} />You <b className="tabular-nums">{pct(me.share)}</b></span>
          {leader.e.id !== PLAYER_ID ? (
            <span className="flex items-center gap-1.5 truncate"><Crown size={13} className="text-gold" /><i className="inline-block size-2.5 rounded-full" style={{ background: leader.e.color }} />{leader.e.name} <b className="tabular-nums">{pct(leader.s.share)}</b></span>
          ) : rival ? (
            <span className="flex items-center gap-1.5 truncate"><Crown size={13} className="text-gold" />Lead over <i className="inline-block size-2.5 rounded-full" style={{ background: rival.e.color }} />{rival.e.name} <b className="tabular-nums">{pct(rival.s.share)}</b></span>
          ) : null}
          <span className="hidden text-gold sm:inline">Goal {B.WIN_SHARE * 100}%</span>
        </div>
      </div>
    </div>
  )
}

export function Controls({ game, onStats, onMenu }: { game: Game; onStats: () => void; onMenu: () => void }) {
  return (
    <div className="panel pointer-events-auto flex items-center gap-1.5 p-1.5">
      <button className="btn px-2.5 py-2" onClick={() => game.setPaused(!game.paused)} title="Pause (Space)">
        {game.paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} fill="currentColor" />}
      </button>
      {SPEEDS.map((s) => (
        <button key={s} className="chip px-2.5 py-2" data-on={!game.paused && game.speed === s} onClick={() => game.setSpeed(s)} title={`Speed ${s}×`}>{s}×</button>
      ))}
      <button className="btn px-2.5 py-2" onClick={onStats} title="Match statistics (Tab)"><BarChart3 size={16} /></button>
      <button className="btn px-2.5 py-2" onClick={onMenu} title="Menu (Esc)"><Menu size={16} /></button>
    </div>
  )
}

export function Leaderboard({ game, stats }: P) {
  const ranked = game.state.empires.map((e, i) => ({ e, s: stats[i] })).filter((r) => r.e.alive).sort((a, b) => b.s.share - a.s.share)
  const top = ranked.slice(0, 5)
  const me = ranked.findIndex((r) => r.e.id === PLAYER_ID)
  if (me >= 5) top.push(ranked[me])
  return (
    <div className="panel pointer-events-auto hidden w-56 p-3 lg:block">
      <div className="label mb-2">Leaderboard</div>
      <ol className="space-y-1.5">
        {top.map((r) => (
          <li key={r.e.id} className="flex items-center gap-2 text-xs font-bold" style={{ color: r.e.id === PLAYER_ID ? '#fff' : '#c4c8d8' }}>
            <span className="muted w-4 text-right tabular-nums">{ranked.indexOf(r) + 1}</span>
            <i className="size-2.5 shrink-0 rounded-full" style={{ background: r.e.color }} />
            <span className="min-w-0 flex-1 truncate">{r.e.name}</span>
            <span className="tabular-nums">{pct(r.s.share)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function Attacks({ game }: { game: Game }) {
  const { state, map } = game
  const out = state.invasions.filter((i) => i.attacker === PLAYER_ID)
  const inc = state.invasions.filter((i) => state.territories[i.target].owner === PLAYER_ID)
  if (!out.length && !inc.length) return null
  return (
    <div className="panel pointer-events-auto w-64 max-w-[calc(100vw-1.5rem)] p-2.5 sm:w-72">
      <div className="mb-2 flex items-center justify-between px-1">
        <span className="label flex items-center gap-2"><Swords size={14} className="text-orange-400" /> Attacks</span>
        <span className="muted text-[0.68rem] font-bold">{out.length} out{inc.length ? ` · ${inc.length} in` : ''}</span>
      </div>
      <div className="max-h-48 space-y-1.5 overflow-y-auto">
        {inc.map((i) => (
          <div key={i.id} className="rounded-md border border-blood/40 bg-blood/10 px-2.5 py-1.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="truncate text-red-300">{state.empires[i.attacker].name} → {map.territories[i.target].name}</span>
              <span className="tabular-nums">{fmt(i.troops)}</span>
            </div>
          </div>
        ))}
        {out.map((i) => {
          const prog = Math.max(0, Math.min(1, 1 - state.territories[i.target].garrison / Math.max(1, i.defStart)))
          return (
            <div key={i.id} className="rounded-md bg-panel2 px-2.5 py-1.5">
              <div className="flex items-center gap-2 text-xs font-bold">
                {i.sea ? <Ship size={13} className="shrink-0 text-sky-300" /> : <Swords size={13} className="shrink-0 text-orange-300" />}
                <span className="min-w-0 flex-1 truncate">{map.territories[i.target].name}</span>
                <span className="tabular-nums">{fmt(i.troops)}</span>
                <button className="rounded p-1 hover:bg-white/10" title="Retreat" onClick={() => game.retreat(i.id)}><Undo2 size={14} /></button>
              </div>
              <div className="mt-1 h-1 rounded bg-black/50"><div className="h-full rounded bg-orange-400" style={{ width: `${prog * 100}%` }} /></div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Stat({ icon, label, value, sub, tone }: { icon: ReactNode; label: string; value: string; sub: string; tone: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 px-2 sm:px-3">
      <div className="grid size-9 shrink-0 place-items-center rounded-md" style={{ background: tone + '26', color: tone }}>{icon}</div>
      <div className="min-w-0">
        <div className="label muted hidden text-[0.6rem] sm:block">{label}</div>
        <div className="text-base font-black leading-tight tabular-nums sm:text-lg">{value}</div>
        <div className="muted text-[0.65rem] font-bold tabular-nums">{sub}</div>
      </div>
    </div>
  )
}

export function ResourceBar({ game, stats }: P) {
  const me = stats[PLAYER_ID]
  const e = game.player
  return (
    <div className="panel pointer-events-auto flex w-full max-w-3xl flex-col gap-2 px-2 py-2.5 sm:flex-row sm:items-center sm:gap-1">
      <div className="flex items-center justify-around sm:justify-start">
        <Stat icon={<Coins size={18} />} label="Money" value={fmt(e.money)} sub={`+${me.income.toFixed(1)}/s`} tone="#f2c14e" />
        <Stat icon={<Users size={18} />} label="Population" value={fmt(me.pop)} sub={`max ${fmt(me.maxPop)}`} tone="#7fb7ff" />
        <Stat icon={<Swords size={18} />} label="Army" value={fmt(e.army)} sub={`cap ${fmt(me.pop * B.ARMY_SHARE)}`} tone="#ff8f5a" />
      </div>
      <div className="mx-2 hidden h-10 w-px bg-white/10 sm:block" />
      <div className="min-w-0 flex-1 px-2">
        <div className="flex items-center justify-between">
          <span className="label">Send {game.troopPct}% per attack</span>
          <span className="text-xs font-black tabular-nums text-orange-300">{fmt(game.commit())}</span>
        </div>
        <input type="range" min={10} max={100} step={5} value={game.troopPct} onChange={(ev) => game.setTroopPct(+ev.target.value)} className="mt-1 w-full" aria-label="Troops per attack" />
      </div>
    </div>
  )
}

export function TerritoryPanel({ game, onClose }: { game: Game; onClose: () => void }) {
  const tid = game.selected
  if (tid < 0) return null
  const t = game.state.territories[tid]
  if (t.owner !== PLAYER_ID) return null
  const info = game.map.territories[tid]
  const money = game.player.money
  const max = maxPopOf(t.basePop, t.cities)
  const cc = cityCost(t.cities), fc = fortCost(t.fort)
  const income = (t.pop * B.POP_INCOME + t.cities * B.CITY_INCOME).toFixed(1)
  return (
    <div className="panel pop-in pointer-events-auto w-72 max-w-[calc(100vw-1.5rem)] p-3.5">
      <div className="mb-3 flex items-start justify-between">
        <div>
          <div className="text-lg font-black leading-tight">{info.name}</div>
          <div className="label text-teal">Your territory</div>
        </div>
        <button className="rounded p-1 hover:bg-white/10" onClick={onClose} aria-label="Close"><X size={16} /></button>
      </div>
      <dl className="mb-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs font-bold">
        <dt className="muted">Population</dt><dd className="text-right tabular-nums">{fmt(t.pop)} / {fmt(max)}</dd>
        <dt className="muted">Garrison</dt><dd className="text-right tabular-nums">{fmt(t.garrison)}</dd>
        <dt className="muted">Defence</dt><dd className="text-right tabular-nums">×{defenceMul(t.fort).toFixed(2)}</dd>
        <dt className="muted">Income</dt><dd className="text-right tabular-nums text-gold">+{income}/s</dd>
      </dl>
      <div className="space-y-2">
        <button className="btn btn-gold w-full justify-between" disabled={t.cities >= B.MAX_CITIES || money < cc} onClick={() => game.buildCity(tid)}>
          <span className="flex items-center gap-2"><Building2 size={15} /> City {t.cities}/{B.MAX_CITIES}</span>
          <span>{t.cities >= B.MAX_CITIES ? 'MAX' : <><Coins size={13} className="inline" /> {fmt(cc)}</>}</span>
        </button>
        <p className="muted -mt-1 text-[0.65rem]">+{Math.round(B.CITY_POP * 100)}% max population and +{B.CITY_INCOME} income per second.</p>
        <button className="btn w-full justify-between" disabled={t.fort >= B.MAX_FORT || money < fc} onClick={() => game.buildFort(tid)}>
          <span className="flex items-center gap-2"><Castle size={15} /> Fortify {t.fort}/{B.MAX_FORT}</span>
          <span>{t.fort >= B.MAX_FORT ? 'MAX' : <><Coins size={13} className="inline" /> {fmt(fc)}</>}</span>
        </button>
        <p className="muted -mt-1 text-[0.65rem]">+{Math.round(B.FORT_DEFENCE * 100)}% defence and a larger garrison.</p>
      </div>
    </div>
  )
}

export function Tooltip({ game, tip }: { game: Game; tip: { tid: number; x: number; y: number } | null }) {
  if (!tip) return null
  const t = game.state.territories[tip.tid]
  const info = game.map.territories[tip.tid]
  const owner = t.owner < 0 ? null : game.state.empires[t.owner]
  let hint: ReactNode = null
  if (t.owner === PLAYER_ID) hint = <span className="text-teal">Click to manage</span>
  else {
    const a = game.assess(tip.tid)
    if (!a?.route) hint = <span className="muted">No route — capture a neighbour first</span>
    else {
      const send = game.commit() * (a.route.sea ? B.SEA_PENALTY : 1)
      const ok = send > a.need * 1.05
      hint = (
        <span className={ok ? 'text-gold' : 'text-red-300'}>
          Click to invade{a.route.sea ? ' by sea' : ''} · sending {fmt(game.commit())} {ok ? '(enough)' : '(may fail)'}
        </span>
      )
    }
  }
  return (
    <div className="pointer-events-none fixed z-30 rounded-md border border-edge bg-[#201f23] px-3.5 py-2.5 shadow-xl" style={{ left: Math.min(tip.x + 16, window.innerWidth - 300), top: Math.min(tip.y + 16, window.innerHeight - 110) }}>
      <div className="flex items-center gap-2 text-sm font-black">
        {owner && <i className="size-2.5 rounded-full" style={{ background: owner.color }} />}
        {info.name} <span className="text-mute">•</span> <span style={{ color: owner?.color ?? '#d8d3c0' }}>{owner ? owner.name : 'Unclaimed'}</span>
      </div>
      <div className="mt-1 text-xs font-bold text-orange-300">
        Pop {fmt(t.pop)} • Defence {fmt(t.garrison * defenceMul(t.fort))}{t.cities ? ` • ${t.cities} cit${t.cities > 1 ? 'ies' : 'y'}` : ''}
      </div>
      <div className="mt-1 text-xs font-bold">{hint}</div>
    </div>
  )
}

export function ToastView({ game }: { game: Game }) {
  const t = game.toast
  if (!t) return null
  const tone = t.tone === 'bad' ? 'border-blood/60 text-red-200' : t.tone === 'good' ? 'border-teal/60 text-teal' : 'border-edge text-white'
  return (
    <div key={t.id} className={`toast panel pointer-events-none px-4 py-2 text-sm font-black ${tone}`}>{t.text}</div>
  )
}
