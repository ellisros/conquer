import { Eye, Home, Lock, Play, RotateCcw, Save, Settings, Trophy, Volume2, VolumeX, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { sound } from '../audio/sound'
import { ACHIEVEMENTS, unlocked } from '../game/achievements'
import type { Game } from '../game/game'
import { display, resetDisplay, setDisplay, type Display } from '../game/display'
import { B, BUILDINGS, RANKS, WEAPON_INFO } from '../sim/balance'
import { HAPPENINGS, MODES, MUTATORS, OPS, POLICIES, SCENARIOS, TECHS, TECH_BRANCHES, TECH_COST, TRAITS } from '../sim/content'
import type { Fx } from '../sim/mods'
import { modeOf } from '../sim/modes'
import { PLAYER_ID } from '../sim/state'
import { BUILDING_TYPES, MAX_LEVEL, WEAPONS } from '../sim/types'
import { clock, fmt } from './format'
import { History } from './History'
import { FxText } from './Nation'

function Modal({ title, onClose, children, wide }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-4" onClick={onClose}>
      <div className={`panel pop-in max-h-full w-full overflow-y-auto p-5 ${wide ? 'max-w-2xl' : 'max-w-sm'}`} style={{ touchAction: 'pan-y' }} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-black tracking-wide">{title}</h2>
          {onClose && <button className="rounded p-1 hover:bg-white/10" onClick={onClose} aria-label="Close"><X size={18} /></button>}
        </div>
        {children}
      </div>
    </div>
  )
}

const GUIDE = ['Basics', 'Buildings', 'Missiles', 'Research', 'Policies', 'Traits', 'Spies', 'Events', 'Modes', 'Rules', 'Keys'] as const

/** The rules, and a reference built from the same tables the game runs on. */
export function HowTo({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<(typeof GUIDE)[number]>('Basics')
  return (
    <Modal title="GUIDE" onClose={onClose} wide>
      <div className="mb-4 flex flex-wrap gap-1">{GUIDE.map((g) => <button key={g} className="chip px-2 py-1 text-[0.66rem]" data-on={g === tab} onClick={() => setTab(g)}>{g}</button>)}</div>
      {tab === 'Basics' ? <Basics /> : <Reference tab={tab} />}
    </Modal>
  )
}

function Entry({ title, text, fx, side }: { title: string; text?: string; fx?: Fx; side?: string }) {
  return (
    <div className="rounded-md border border-edge bg-panel2 p-2.5">
      <div className="flex justify-between gap-2 text-sm font-black"><span>{title}</span>{side && <span className="shrink-0 text-xs text-mute">{side}</span>}</div>
      {text && <p className="mt-0.5 text-xs text-mute">{text}</p>}
      {fx && <div className="mt-1"><FxText fx={fx} /></div>}
    </div>
  )
}

const KEYS: [string, string][] = [
  ['Left-click', 'Attack or expand toward that spot; again to reinforce'], ['Right-click', 'Inspect land or a building'], ['Shift + click', 'Keep placing buildings or firing'],
  ['Enter', 'Expand into free land on every border'], ['Backspace', 'Call all armies home'], ['[ and ]', 'Send fewer or more troops'],
  ['T', 'Research'], ['N', 'Policies'], ['O', 'Spies'], ['G', 'Ministers'], ['V', 'Next map mode'], ['.', 'Upgrade the selected building'], ['Delete', 'Demolish the selected building'],
  ['Space', 'Pause'], ['1–4', 'Game speed'], ['Tab', 'World stats'], ['+ and −', 'Zoom'], ['H', 'Find my country'], ['M', 'Minimap'], ['Esc', 'Cancel, close, or open the menu'],
  ...BUILDING_TYPES.filter((t) => BUILDINGS[t].key).map((t) => [BUILDINGS[t].key, `Build: ${BUILDINGS[t].name}`] as [string, string]),
  ...WEAPONS.filter((w) => WEAPON_INFO[w].key).map((w) => [WEAPON_INFO[w].key, `Launch: ${WEAPON_INFO[w].name}`] as [string, string]),
]

function Reference({ tab }: { tab: Exclude<(typeof GUIDE)[number], 'Basics'> }) {
  const grid = (items: ReactNode) => <div className="grid gap-2 sm:grid-cols-2">{items}</div>
  switch (tab) {
    case 'Buildings': return <><p className="mb-3 text-xs text-mute">Buildings go up to level {MAX_LEVEL}; each level adds {B.LEVEL_POWER * 100}% of the base effect. Specialist bonuses stop counting past their limit.</p>{grid(BUILDING_TYPES.map((t) => <Entry key={t} title={BUILDINGS[t].name} side={`${BUILDINGS[t].base}g`} text={BUILDINGS[t].blurb} fx={BUILDINGS[t].fx} />))}</>
    case 'Missiles': return grid(WEAPONS.map((w) => <Entry key={w} title={WEAPON_INFO[w].name} side={`${WEAPON_INFO[w].cost}g · ${WEAPON_INFO[w].radius}px`} text={WEAPON_INFO[w].blurb} />))
    case 'Research': return <>{TECH_BRANCHES.map((b) => <section key={b} className="mb-4"><h3 className="label mb-2">{b}</h3>{grid(TECHS.filter((t) => t.branch === b).map((t) => <Entry key={t.id} title={t.name} side={`${TECH_COST[t.tier]}g`} fx={t.fx} />))}</section>)}</>
    case 'Policies': return grid(POLICIES.map((p) => <Entry key={p.id} title={p.name} fx={p.fx} />))
    case 'Traits': return grid(TRAITS.map((p) => <Entry key={p.id} title={p.name} fx={p.fx} />))
    case 'Spies': return grid(OPS.map((o) => <Entry key={o.id} title={o.name} side={`${o.cost}g · ${o.odds * 100}%`} text={o.text} />))
    case 'Events': return grid(HAPPENINGS.map((h) => <Entry key={h.id} title={h.name} side={h.secs ? `${h.secs} s` : undefined} text={h.text} fx={h.fx} />))
    case 'Modes': return <>{grid(MODES.map((x) => <Entry key={x.id} title={x.name} text={x.text} />))}<h3 className="label mb-2 mt-4">Scenarios</h3>{grid(SCENARIOS.map((x) => <Entry key={x.id} title={x.name} text={x.text} />))}</>
    case 'Rules': return grid(MUTATORS.map((x) => <Entry key={x.id} title={x.name} side={x.side === 'me' ? 'you only' : x.side === 'them' ? 'rivals only' : undefined} text={x.text} fx={x.fx} />))
    case 'Keys': return <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">{KEYS.map(([k, v]) => <div key={k + v} className="flex items-center gap-3 text-xs"><kbd className="min-w-[5.5rem] rounded border border-edge bg-panel2 px-2 py-1 text-center font-black">{k}</kbd><span className="text-mute">{v}</span></div>)}</div>
  }
}

function Basics() {
  return (
      <div className="flex flex-col gap-3 text-sm leading-relaxed">
        <p><b className="text-gold">Start.</b> When the match loads, click any free land to place your country, then press Start. Dozens of rival countries begin as small discs around the world.</p>
        <p><b className="text-gold">Goal.</b> Control 40% of all land, or be the last country standing. Other modes have their own rules: see Modes.</p>
        <p><b className="text-gold">Your nation.</b> Research (T), policies (N), spies (O) and ministers (G) sit under the top bar. Every bonus adds up; the Nation tab lists where each one comes from. Past {B.SPRAWL_FROM * 100}% of the world, overextension slows you down.</p>
        <p><b className="text-gold">The map.</b> Every pixel is a unit of land. Scroll to zoom down to single pixels, drag to pan, or click the minimap. Red arrows at the screen edge point at attacks on you that are out of view.</p>
        <p><b className="text-gold">Attacking.</b> Click land that isn't yours: troops march at once, and clicking again reinforces the front. Right-click (or long-press) anywhere to inspect instead. The Send slider sets how much of your army goes. Troops take land pixel by pixel from your border; more troops push faster. Enemy land costs far more than empty land, and both sides lose soldiers. The <b>×</b> on a front pill retreats the survivors.</p>
        <p><b className="text-gold">Boats.</b> Land you can't walk to is invaded by sea: click it and a troop boat sails from your nearest coast. You have 2 boats, plus 1 per Port.</p>
        <p><b className="text-gold">Army and economy.</b> Your population is your strength: troops are drawn from it, everyone else works and pays gold. The Army slider sets how much of it serves. A big army trains faster and hits harder but earns less. Hire mercenaries when you need troops right now.</p>
        <p><b className="text-gold">Diplomacy.</b> Inspect a rival and press Propose peace: a treaty stops all attacks both ways for {B.PACT_TIME} s. Countries at war elsewhere, or facing a bigger army, say yes more often; warlords rarely do. Rivals losing to you may beg for peace. Gifts raise their opinion of you; once they like you enough, a treaty can become an alliance and they march when you are attacked. You can break a treaty, but they won't forget it, and a strong warlord may break one with you.</p>
        <p><b className="text-gold">Missiles.</b> Build a Missile silo, then pick a weapon from the Missiles tab and click a target anywhere. Strikes kill troops and buildings; atom and hydrogen bombs burn the land back to empty, radioactive ground. The target sees it coming: Air defence sites shoot down missiles aimed into their cover (blue rings while you aim), big warheads are harder to stop.</p>
        <p><b className="text-gold">Encirclement.</b> Surround a pocket of land with no coast and it surrenders to you all at once. Watch your own enclaves.</p>
        <p><b className="text-gold">Progress.</b> Objectives pay gold; growing your share of the world raises your rank ({RANKS.slice(1).map((r) => r.name).join(', ')}), each with a reward. Destroying a country hands you its treasury.</p>
      </div>
  )
}

export function PauseMenu({ game, onResume, onQuit }: { game: Game; onResume: () => void; onQuit: () => void }) {
  return (
    <Modal title="PAUSED">
      <div className="flex flex-col gap-2.5">
        <button className="btn btn-gold py-3" onClick={onResume}><Play size={16} fill="currentColor" /> Resume</button>
        <button className="btn" onClick={() => game.say(game.save() ? 'Game saved' : 'Could not save (storage full?)', 'good')}><Save size={16} /> Save game</button>
        <SettingsButton />
        <button className="btn btn-red" onClick={() => { game.save(); onQuit() }}><Home size={16} /> Save &amp; quit</button>
      </div>
    </Modal>
  )
}

export function StatsModal({ game, onClose }: { game: Game; onClose: () => void }) {
  const rows = [...game.state.empires].sort((a, b) => b.pixels - a.pixels)
  return (
    <Modal title="WORLD STATS" onClose={onClose} wide>
      <History game={game} />
      <table className="w-full text-left text-xs font-bold">
        <thead className="label muted"><tr><th className="py-1">Country</th><th>Land</th><th>Pop</th><th>Troops</th><th>Gold</th><th>Tech</th><th>Buildings</th><th>Opinion</th></tr></thead>
        <tbody>
          {rows.map((e) => (
            <tr key={e.id} className={`border-t border-white/5 ${e.alive ? '' : 'opacity-40 line-through'} ${e.id === PLAYER_ID ? 'text-gold' : ''}`}>
              <td className="py-1"><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: e.color }} />{e.name}</td>
              <td className="tabular-nums">{((e.pixels / game.world.landCount) * 100).toFixed(1)}%</td>
              <td className="tabular-nums">{fmt(e.pop)}</td>
              <td className="tabular-nums">{fmt(e.troops)}</td>
              <td className="tabular-nums">{e.id === PLAYER_ID ? fmt(e.gold) : '—'}</td>
              <td className="tabular-nums">{e.techs.length}</td>
              <td className="tabular-nums">{BUILDING_TYPES.reduce((n, t) => n + e.counts[t], 0)}</td>
              <td className="tabular-nums">{e.id === PLAYER_ID ? '—' : Math.round(e.opinion)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}

export function EndModal({ game, onAgain, onMenu, onRematch, onWatch }: { game: Game; onAgain: () => void; onMenu: () => void; onRematch: () => void; onWatch?: () => void }) {
  const { state } = game
  const won = state.over && state.winner === PLAYER_ID
  const winner = state.winner >= 0 ? state.empires[state.winner].name : null
  const p = game.player
  return (
    <Modal wide title={won ? 'VICTORY' : state.over ? 'DEFEAT' : 'ELIMINATED'}>
      <p className="mb-4 text-sm text-mute">
        {won ? `You won: ${modeOf(state).name}.` : state.over ? `${winner} won: ${modeOf(state).name}.` : 'Your country has been wiped out.'} Match lasted {clock(state.time)}.
      </p>
      <History game={game} />
      <div className="mb-4 grid grid-cols-3 gap-1.5 text-center">
        {[
          ['Peak share', `${(p.peak * 100).toFixed(1)}%`],
          ['Rank', RANKS[p.rank].name],
          ['Countries destroyed', String(p.kills)],
          ['Objectives', String(state.goalsDone)],
          ['Trade gold', fmt(p.tradeGold)],
          ['Boat landings', String(p.landings)],
          ['Technologies', String(p.techs.length)],
          ['Upgrades', String(p.upgrades)],
          ['Missiles launched', String(p.launched)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-md bg-white/[0.04] px-1.5 py-1.5"><div className="truncate text-sm font-black tabular-nums">{v}</div><div className="label muted text-[0.52rem] leading-tight">{k}</div></div>
        ))}
      </div>
      <div className="flex flex-col gap-2.5">
        <button className="btn btn-gold py-3" onClick={onAgain}><RotateCcw size={16} /> {state.config.scenario ? 'Try again' : 'Play again, same settings'}</button>
        <button className="btn" onClick={onRematch}><Play size={16} /> Change settings</button>
        {onWatch && <button className="btn" onClick={onWatch}><Eye size={16} /> Keep watching</button>}
        <button className="btn" onClick={onMenu}><Home size={16} /> Main menu</button>
      </div>
    </Modal>
  )
}

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex justify-between text-xs font-bold"><span>{label}</span><span className="tabular-nums text-mute">{Math.round(value * 100)}%</span></span>
      <input type="range" min={0} max={100} value={Math.round(value * 100)} onChange={(e) => onChange(+e.target.value / 100)} />
    </label>
  )
}

const TOGGLES: [keyof Display, string][] = [
  ['shake', 'Screen shake'], ['flash', 'Blast flash'], ['sparkle', 'Sea sparkle'], ['labels', 'Country names'], ['troops', 'Troops on map'], ['icons', 'Building icons'],
  ['floaters', 'Gold pop-ups'], ['feed', 'News feed'], ['quickAttack', 'Click to attack'], ['pauseOnMissile', 'Pause if targeted'],
]

function Choice({ label, value, options, onChange }: { label: string; value: number; options: [number, string][]; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs font-bold">
      <span>{label}</span>
      <span className="flex gap-1">{options.map(([v, t]) => <button key={v} className="chip px-2.5 py-1 text-[0.66rem]" data-on={v === value} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</span>
    </div>
  )
}

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const [s, setS] = useState(sound.settings)
  const set = (patch: Partial<typeof s>) => { sound.set(patch); setS({ ...sound.settings }) }
  const [, bump] = useState(0)
  const show = (patch: Partial<Display>) => { setDisplay(patch); bump((n) => n + 1) }
  return (
    <Modal title="SETTINGS" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <h3 className="label">Sound</h3>
        <button className={`btn ${s.muted ? 'btn-red' : ''}`} onClick={() => set({ muted: !s.muted })}>{s.muted ? <VolumeX size={16} /> : <Volume2 size={16} />} {s.muted ? 'Sound off' : 'Sound on'}</button>
        <Slider label="Master" value={s.master} onChange={(v) => set({ master: v })} />
        <Slider label="Effects" value={s.sfx} onChange={(v) => { set({ sfx: v }); sound.play('coin') }} />
        <Slider label="Music" value={s.music} onChange={(v) => set({ music: v })} />
        <h3 className="label mt-1">Graphics</h3>
        <Choice label="Resolution" value={display.scale} options={[[1, 'Full'], [0.75, '75%'], [0.5, '50%']]} onChange={(scale) => show({ scale })} />
        <Choice label="Frame limit" value={display.fps} options={[[0, 'Off'], [60, '60'], [30, '30']]} onChange={(fps) => show({ fps })} />
        <Choice label="Interface size" value={display.ui} options={[[0.85, 'S'], [1, 'M'], [1.15, 'L']]} onChange={(ui) => show({ ui })} />
        <div className="grid grid-cols-2 gap-1.5">
          {TOGGLES.map(([k, label]) => <button key={k} role="switch" aria-checked={!!display[k]} className="chip flex items-center justify-between text-left text-[0.66rem] tracking-normal" data-on={!!display[k]} onClick={() => show({ [k]: !display[k] })}>{label}<span className="text-mute">{display[k] ? 'on' : 'off'}</span></button>)}
        </div>
        <button className="btn" onClick={() => { resetDisplay(); bump((n) => n + 1) }}>Reset graphics</button>
        <p className="text-[0.68rem] text-mute">Settings are saved on this device.</p>
      </div>
    </Modal>
  )
}

export function SettingsButton({ className = 'btn' }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}><Settings size={16} /> Settings</button>
      {open && createPortal(<SettingsModal onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

export function AchievementsModal({ onClose }: { onClose: () => void }) {
  const have = unlocked()
  return (
    <Modal title="ACHIEVEMENTS" onClose={onClose} wide>
      <p className="mb-3 text-xs text-mute">{have.size} of {ACHIEVEMENTS.length} unlocked</p>
      {[...new Set(ACHIEVEMENTS.map((a) => a.cat))].map((cat) => {
        const list = ACHIEVEMENTS.filter((a) => a.cat === cat)
        return (
          <section key={cat} className="mb-4">
            <h3 className="label mb-2 flex justify-between"><span>{cat}</span><span className="muted tabular-nums">{list.filter((a) => have.has(a.id)).length}/{list.length}</span></h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {list.map((a) => {
                const on = have.has(a.id)
                return (
                  <div key={a.id} className={`flex items-center gap-3 rounded-md border p-2.5 ${on ? 'border-gold/50 bg-gold/10' : 'border-edge bg-panel2 opacity-60'}`}>
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${on ? 'bg-gold/20 text-gold' : 'bg-white/5 text-mute'}`}>{on ? <Trophy size={16} /> : <Lock size={14} />}</span>
                    <div><div className="text-sm font-black">{a.name}</div><div className="text-xs text-mute">{a.text}</div></div>
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </Modal>
  )
}
