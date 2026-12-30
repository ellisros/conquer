import { ArrowUpCircle, Bot, Check, Coins, Flag, FlaskConical, Lock, Scale, VenetianMask, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Game } from '../game/game'
import { BUILDINGS } from '../sim/balance'
import { upgradeCost } from '../sim/buildings'
import { OPS, POLICIES, TECHS, TECH_BRANCHES, TECH_COST, TECH_TIME } from '../sim/content'
import { fxLines, type Fx } from '../sim/mods'
import { RANK_FOR_SLOT, borders, hasRule, opCost, opOdds, policySlots, sources, techOf } from '../sim/nation'
import { PLAYER_ID } from '../sim/state'
import { BUILDING_TYPES, MAX_LEVEL, type Auto } from '../sim/types'
import { clock, fmt } from './format'
import { ICON } from './icons'

export type NationTab = 'research' | 'policies' | 'spies' | 'ministers' | 'nation'
export const NATION_TABS: { id: NationTab; name: string; key: string; icon: typeof Flag }[] = [
  { id: 'research', name: 'Research', key: 'T', icon: FlaskConical },
  { id: 'policies', name: 'Policies', key: 'N', icon: Scale },
  { id: 'spies', name: 'Spies', key: 'O', icon: VenetianMask },
  { id: 'ministers', name: 'Ministers', key: 'G', icon: Bot },
  { id: 'nation', name: 'Nation', key: '', icon: Flag },
]

export function FxText({ fx, n }: { fx: Fx; n?: number }) {
  return <span className="flex flex-wrap gap-x-2 text-[0.66rem] font-bold leading-snug">{fxLines(fx, n).map((l) => <span key={l.text} className={l.good ? 'text-teal' : 'text-[#ff9a8a]'}>{l.text}</span>)}</span>
}

/** Always-visible shortcuts under the top bar; a dot marks something waiting for a decision. */
export function NationBar({ game, tab, open }: { game: Game; tab: NationTab | null; open: (t: NationTab | null) => void }) {
  const p = game.player, s = game.state
  const r = p.research && techOf(p.research.id)
  const canStudy = !p.research && !hasRule(s, 'noTech') && TECH_BRANCHES.some((b) => { const t = TECHS.find((x) => x.branch === b && !p.techs.includes(x.id)); return t && p.gold >= TECH_COST[t.tier] })
  const alert: Partial<Record<NationTab, boolean>> = { research: canStudy, policies: p.policies.length < policySlots(p) && s.time >= p.policyAt }
  const sub: Record<NationTab, string> = {
    research: r ? `${r.name} ${Math.round(100 - (p.research!.left / p.research!.total) * 100)}%` : `${p.techs.length}/${TECHS.length}`,
    policies: `${p.policies.length}/${policySlots(p)}`, spies: '', ministers: Object.values(p.auto).some(Boolean) ? 'on' : 'off', nation: '',
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {NATION_TABS.map((t) => (
        <button key={t.id} className="pill pointer-events-auto relative cursor-pointer hover:brightness-125" data-on={tab === t.id} title={t.key ? `${t.name} (${t.key})` : t.name} onClick={() => open(tab === t.id ? null : t.id)}>
          <t.icon size={13} className={tab === t.id ? 'text-gold' : 'text-sky'} />{t.name}
          {sub[t.id] && <span className="hidden font-bold sm:inline tabular-nums text-mute">{sub[t.id]}</span>}
          {alert[t.id] && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-gold ring-2 ring-black/60" aria-label="Decision waiting" />}
        </button>
      ))}
      {p.buffs.map((b) => (
        <span key={b.id} className={`pill pointer-events-auto ${b.good ? '!border-teal/60' : 'pill-bad'}`} title={fxLines(b.fx).map((l) => l.text).join(', ')}>
          {b.name}<span className="tabular-nums text-mute">{Math.max(0, Math.ceil(b.until - s.time))} s</span>
        </span>
      ))}
    </div>
  )
}

export function NationPanel({ game, tab, setTab }: { game: Game; tab: NationTab; setTab: (t: NationTab | null) => void }) {
  return (
    <section className="panel bg-panel! pop-in pointer-events-auto flex max-h-full min-h-0 w-[min(27rem,94vw)] flex-col p-3" aria-label="Nation">
      <div className="mb-2 flex items-center justify-between gap-1">
        <b className="text-sm sm:hidden">{NATION_TABS.find((t) => t.id === tab)!.name}</b>
        {NATION_TABS.map((t) => <button key={t.id} className="ibtn hidden flex-1 text-[0.66rem] font-black sm:inline-grid" data-on={tab === t.id} onClick={() => setTab(t.id)}>{t.name}</button>)}
        <button className="ibtn" onClick={() => setTab(null)} aria-label="Close"><X size={14} /></button>
      </div>
      <div className="min-h-0 overflow-y-auto pr-1" style={{ touchAction: 'pan-y' }}>
        {tab === 'research' ? <Research game={game} /> : tab === 'policies' ? <Policies game={game} /> : tab === 'spies' ? <Spies game={game} /> : tab === 'ministers' ? <Ministers game={game} /> : <Summary game={game} />}
      </div>
    </section>
  )
}

const Card = ({ on, children }: { on?: boolean; children: ReactNode }) => <div className={`rounded-md border p-2 ${on ? 'border-gold/60 bg-gold/10' : 'border-white/8 bg-white/[0.03]'}`}>{children}</div>
const Price = ({ n, have }: { n: number; have: number }) => <span className={`inline-flex items-center gap-0.5 tabular-nums ${have >= n ? 'text-gold' : 'text-blood'}`}><Coins size={10} />{fmt(n)}</span>

function Research({ game }: { game: Game }) {
  const p = game.player
  if (hasRule(game.state, 'noTech')) return <p className="text-xs text-mute">Research is disabled in this match.</p>
  const cur = p.research && techOf(p.research.id)
  return (
    <div className="flex flex-col gap-1.5">
      {cur && p.research ? (
        <Card on>
          <div className="flex justify-between text-xs font-black"><span>{cur.name}</span><span className="tabular-nums text-mute">{Math.ceil(p.research.left / p.mods.study)} s</span></div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/40"><div className="h-full bg-gold" style={{ width: `${100 - (p.research.left / p.research.total) * 100}%` }} /></div>
        </Card>
      ) : <p className="text-[0.7rem] font-bold text-gold">Pick something to research. One project at a time.</p>}
      {TECH_BRANCHES.map((branch) => {
        const list = TECHS.filter((t) => t.branch === branch)
        const next = list.find((t) => !p.techs.includes(t.id))
        const cost = next ? TECH_COST[next.tier] : 0
        return (
          <Card key={branch}>
            <div className="flex items-center justify-between">
              <span className="label muted">{branch}</span>
              <span className="flex gap-1">{list.map((t) => {
                const known = p.techs.includes(t.id)
                return <span key={t.id} title={`${t.name}: ${fxLines(t.fx).map((l) => l.text).join(', ')}`} className={`h-2.5 w-2.5 rounded-[2px] ${known ? 'bg-gold' : t === cur ? 'animate-pulse bg-sky' : 'bg-white/15'}`} />
              })}</span>
            </div>
            {next ? (
              <div className="mt-1 flex items-center justify-between gap-2">
                <div className="min-w-0"><div className="text-xs font-black">{next.name}</div><FxText fx={next.fx} /></div>
                <button className="btn shrink-0 px-2.5 py-1.5 text-[0.66rem] tracking-normal" disabled={!!p.research || p.gold < cost} onClick={() => game.research(next.id)}>
                  <Price n={cost} have={p.gold} /> · {Math.round(TECH_TIME[next.tier] / p.mods.study)} s
                </button>
              </div>
            ) : <div className="mt-1 text-xs font-bold text-teal">Branch complete</div>}
          </Card>
        )
      })}
    </div>
  )
}

function Policies({ game }: { game: Game }) {
  const p = game.player, slots = policySlots(p), wait = Math.max(0, Math.ceil(p.policyAt - game.state.time))
  const more = RANK_FOR_SLOT(slots)
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[0.7rem] font-bold text-mute">{p.policies.length} of {slots} slots used{more && slots < 3 ? ` · next slot at ${more} rank` : ''}{wait ? <span className="text-gold"> · next vote in {wait} s</span> : ''}</p>
      {POLICIES.map((o) => {
        const on = p.policies.includes(o.id)
        return (
          <button key={o.id} className={`flex cursor-pointer items-center gap-2 rounded-md border p-2 text-left disabled:cursor-not-allowed disabled:opacity-45 ${on ? 'border-gold/60 bg-gold/10' : 'border-white/8 bg-white/[0.03] hover:bg-white/8'}`} disabled={wait > 0 || (!on && p.policies.length >= slots)} aria-pressed={on} onClick={() => game.policy(o.id)}>
            <span className={`grid h-5 w-5 shrink-0 place-items-center rounded border ${on ? 'border-gold bg-gold text-black' : 'border-white/25'}`}>{on && <Check size={13} />}</span>
            <span><span className="block text-xs font-black">{o.name}</span><FxText fx={o.fx} /></span>
          </button>
        )
      })}
    </div>
  )
}

function Spies({ game }: { game: Game }) {
  const s = game.state, p = game.player
  // Neighbours change slowly: work them out once per opening, not on every refresh.
  const [near] = useState(() => new Set(s.empires.filter((e) => e.alive && e.id !== PLAYER_ID && borders(s, game.world, e, PLAYER_ID)).map((e) => e.id)))
  const [pick, setPick] = useState(-1)
  if (hasRule(s, 'noSpies')) return <p className="text-xs text-mute">Spies are disabled in this match.</p>
  const list = s.empires.filter((e) => e.alive && e.id !== PLAYER_ID).sort((a, b) => Number(near.has(b.id)) - Number(near.has(a.id)) || b.pixels - a.pixels)
  const sel = pick >= 0 && s.empires[pick].alive ? pick : game.selEmpire > 0 && s.empires[game.selEmpire]?.alive ? game.selEmpire : list[0]?.id ?? -1
  if (sel < 0) return <p className="text-xs text-mute">Nobody left to spy on.</p>
  const t = s.empires[sel]
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex items-center gap-2 text-xs font-bold">Target
        <select className="min-w-0 flex-1 rounded-md border border-edge bg-panel2 px-2 py-1.5 text-xs font-bold" value={sel} onChange={(e) => { setPick(+e.target.value); game.selEmpire = +e.target.value; game.notify() }}>
          {list.map((e) => <option key={e.id} value={e.id}>{e.name}{near.has(e.id) ? ' (neighbour)' : ''}</option>)}
        </select>
      </label>
      <p className="text-[0.68rem] font-bold text-mute">{fmt(t.gold)} gold · {fmt(t.troops)} troops · {t.techs.length} technologies. Failing makes them like you less.</p>
      {OPS.map((o) => {
        const cost = opCost(s, o.id, sel), wait = Math.max(0, Math.ceil((p.opsAt[o.id] ?? 0) - s.time)), odds = Math.round(opOdds(s, PLAYER_ID, sel, o.id) * 100)
        return (
          <Card key={o.id}>
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0"><div className="text-xs font-black">{o.name} <span className="font-bold tabular-nums text-mute">{odds}%</span></div><div className="text-[0.66rem] font-bold leading-snug text-mute">{o.text}</div></div>
              <button className="btn shrink-0 px-2.5 py-1.5 text-[0.66rem] tracking-normal" disabled={wait > 0 || p.gold < cost} onClick={() => game.spy(sel, o.id)}>{wait ? `${wait} s` : <Price n={cost} have={p.gold} />}</button>
            </div>
          </Card>
        )
      })}
    </div>
  )
}

const AUTO: [keyof Auto, string, string][] = [
  ['research', 'Minister of Science', 'Buys the next useful technology whenever nothing is being researched.'],
  ['build', 'Minister of Works', 'Builds what the country needs most as soon as you can pay for it.'],
  ['upgrade', 'Minister of Improvement', 'Upgrades buildings when there is gold to spare.'],
  ['expand', 'Minister of Settlement', 'Sends 35% of your troops into free land while nobody is attacking you.'],
]

function Ministers({ game }: { game: Game }) {
  const p = game.player
  const owned = BUILDING_TYPES.filter((t) => p.counts[t] > 0)
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[0.7rem] font-bold text-mute">Hand off the routine. Ministers spend your gold; you keep the wars.</p>
      {AUTO.map(([k, name, text]) => (
        <button key={k} role="switch" aria-checked={p.auto[k]} className={`flex cursor-pointer items-center justify-between gap-3 rounded-md border p-2 text-left ${p.auto[k] ? 'border-teal/60 bg-teal/10' : 'border-white/8 bg-white/[0.03] hover:bg-white/8'}`} onClick={() => game.toggleAuto(k)}>
          <span><span className="block text-xs font-black">{name}</span><span className="block text-[0.66rem] font-bold leading-snug text-mute">{text}</span></span>
          <span className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${p.auto[k] ? 'bg-teal' : 'bg-white/20'}`}><span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-[left] ${p.auto[k] ? 'left-3.5' : 'left-0.5'}`} /></span>
        </button>
      ))}
      <h3 className="label muted mt-2">Upgrade buildings</h3>
      {!owned.length && <p className="text-xs text-mute">You own no buildings yet.</p>}
      {owned.map((t) => {
        const mine = game.state.byType[t].filter((b) => b.owner === PLAYER_ID)
        const low = mine.filter((b) => b.level < MAX_LEVEL).sort((a, b) => a.level - b.level)[0]
        const Icon = ICON[t]
        const cost = low ? upgradeCost(game.state, low) : 0
        return (
          <div key={t} className="flex items-center gap-2 text-xs font-bold">
            <Icon size={14} className="text-gold" /><span className="flex-1">{BUILDINGS[t].name} ×{mine.length}</span>
            <span className="tabular-nums text-mute">avg. level {(mine.reduce((n, b) => n + b.level, 0) / Math.max(1, mine.length)).toFixed(1)}</span>
            <button className="btn px-2 py-1 text-[0.62rem] tracking-normal" disabled={!low || p.gold < cost} title="Upgrades the lowest level first, as far as your gold goes" onClick={() => game.upgradeAll(t)}><ArrowUpCircle size={12} /> {low ? <Price n={cost} have={p.gold} /> : 'max'}</button>
          </div>
        )
      })}
    </div>
  )
}

function Summary({ game }: { game: Game }) {
  const p = game.player, s = game.state
  const list = sources(s, p).filter((x) => x.name)
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[0.7rem] font-bold text-mute">Everything that makes your country different, {clock(s.time)} into the match.</p>
      {!list.length && <p className="text-xs text-mute">Nothing yet. Research, policies and specialist buildings add up here.</p>}
      {list.map((x, i) => <Card key={x.name + i}><div className="flex justify-between text-xs font-black"><span>{x.name}{x.n > 1 ? ` ×${Math.round(x.n * 10) / 10}` : ''}</span></div><FxText fx={x.fx} n={x.n} /></Card>)}
      {policySlots(p) < 3 && <p className="flex items-center gap-1 text-[0.66rem] font-bold text-mute"><Lock size={11} /> Rise in rank for more policy slots.</p>}
    </div>
  )
}
